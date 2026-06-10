package com.penguinscribe.nativeapp.service

import ai.picovoice.porcupine.*
import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.*
import android.os.*
import androidx.core.app.NotificationCompat
import com.penguinscribe.nativeapp.BuildConfig
import com.penguinscribe.nativeapp.R
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean

class HandsFreeRecordingService : Service() {

    private var porcupine: Porcupine? = null
    private var audioRecord: AudioRecord? = null
    private val isRunning = AtomicBoolean(false)
    private var isRecording = false
    private var currentOutputFile: File? = null
    private var outputStream: FileOutputStream? = null
    private var totalAudioLen: Long = 0

    private val handler = Handler(Looper.getMainLooper())

    companion object {
        const val CHANNEL_ID = "HandsFreeRecordingChannel"
        const val NOTIFICATION_ID = 101
        
        const val ACTION_STATE_CHANGED = "com.penguinscribe.STATE_CHANGED"
        const val EXTRA_STATE = "extra_state"
        const val EXTRA_FILE_PATH = "extra_file_path"
        const val EXTRA_MIC_ID = "extra_mic_id"
        const val EXTRA_DURATION_MS = "extra_duration_ms"
        const val EXTRA_FILE_SIZE = "extra_file_size"
        
        const val STATE_IDLE = "IDLE"
        const val STATE_LISTENING = "LISTENING"
        const val STATE_RECORDING = "RECORDING"
        const val STATE_PAUSED = "PAUSED"
        const val STATE_FINISHED = "FINISHED"
        const val STATE_ERROR = "ERROR"
        
        const val SAMPLE_RATE = 16000
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val micId = intent?.getIntExtra(EXTRA_MIC_ID, -1) ?: -1
        
        val notification = buildNotification("Hands-Free Active")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        
        if (!isRunning.get()) {
            startEngine(micId)
        }
        return START_STICKY
    }

    private fun startEngine(preferredMicId: Int) {
        isRunning.set(true)
        Thread {
            try {
                initPorcupine()
                val frameLength = porcupine?.frameLength ?: 512
                val bufferSize = AudioRecord.getMinBufferSize(
                    SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT
                ).coerceAtLeast(frameLength * 2)

                audioRecord = AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize
                )

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && preferredMicId != -1) {
                    val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                    val devices = audioManager.getDevices(AudioManager.GET_DEVICES_INPUTS)
                    val targetDevice = devices.find { it.id == preferredMicId }
                    if (targetDevice != null) {
                        audioRecord?.setPreferredDevice(targetDevice)
                    }
                }

                if (audioRecord?.state != AudioRecord.STATE_INITIALIZED) {
                    throw Exception("AudioRecord failed to initialize")
                }

                audioRecord?.startRecording()
                broadcastState(STATE_LISTENING)

                val audioBuffer = ShortArray(frameLength)

                while (isRunning.get()) {
                    val read = audioRecord?.read(audioBuffer, 0, frameLength) ?: 0
                    if (read == frameLength) {
                        val keywordIndex = porcupine?.process(audioBuffer) ?: -1
                        if (keywordIndex >= 0) {
                            handleKeyword(keywordIndex)
                        }

                        if (isRecording) {
                            writeAudioDataToFile(audioBuffer)
                            totalAudioLen += read * 2
                        }
                    }
                }
            } catch (e: Exception) {
                e.printStackTrace()
                broadcastState(STATE_ERROR)
            } finally {
                stopEngineInternal()
            }
        }.start()
    }

    private fun initPorcupine() {
        val keywordPaths = arrayOf(
            extractAsset("Start_en_android_v4_0_0.ppn"),
            extractAsset("Stop-recording_en_android_v4_0_0.ppn"),
            extractAsset("finish_en_android_v4_0_0.ppn")
        )
        porcupine = Porcupine.Builder()
            .setAccessKey(BuildConfig.PICOVOICE_ACCESS_KEY)
            .setKeywordPaths(keywordPaths)
            .build(this)
    }

    private fun handleKeyword(index: Int) {
        handler.post {
            when (index) {
                0 -> startRecordingSession()
                1 -> pauseRecordingSession()
                2 -> finishRecordingSession()
            }
        }
    }

    private fun startRecordingSession() {
        if (isRecording) return
        try {
            if (currentOutputFile == null) {
                val dir = File(filesDir, "recordings")
                if (!dir.exists()) dir.mkdirs()
                // Use .m4a extension as requested by backend/metadata, even though it's technically WAV/PCM
                // The backend API might rely on extension for storage path.
                // However, Android AudioRecord produces PCM. To be safe with the backend, let's keep .wav 
                // but AuthRepository will send the correct MIME type 'audio/mp4' (or we should use MediaRecorder for AAC/M4A).
                // 
                // Since the user wants to keep the "hands-free engine behavior" which uses AudioRecord for concurrent mic access,
                // we are stuck with PCM. We will save as .wav but upload with the MIME type the backend expects (audio/mp4)
                // or we can just use .wav extension and let the backend handle it if it supports it.
                // The prompt explicitly says: "Do NOT change hands-free command engine behavior."
                // So we keep PCM/WAV generation.
                
                currentOutputFile = File(dir, "rec_${System.currentTimeMillis()}.wav")
                outputStream = FileOutputStream(currentOutputFile)
                writeWavHeader(outputStream!!, 0) 
                totalAudioLen = 0
            }
            isRecording = true
            broadcastState(STATE_RECORDING)
        } catch (e: Exception) {
            broadcastState(STATE_ERROR)
        }
    }

    private fun pauseRecordingSession() {
        if (!isRecording) return
        isRecording = false
        broadcastState(STATE_PAUSED)
    }

    private fun finishRecordingSession() {
        val finalizedFile = currentOutputFile
        isRecording = false
        outputStream?.close()
        outputStream = null
        
        var durationMs = 0L
        var fileSize = 0L
        
        if (finalizedFile != null && finalizedFile.exists()) {
            updateWavHeader(finalizedFile)
            durationMs = (totalAudioLen / 2) * 1000 / SAMPLE_RATE
            fileSize = finalizedFile.length()
        }
        
        broadcastState(STATE_FINISHED, finalizedFile?.absolutePath, durationMs, fileSize)
        currentOutputFile = null
        
        // Stop service automatically after finishing
        stopSelf()
    }

    private fun writeAudioDataToFile(buffer: ShortArray) {
        val byteBuffer = ByteBuffer.allocate(buffer.size * 2)
        byteBuffer.order(ByteOrder.LITTLE_ENDIAN)
        for (s in buffer) byteBuffer.putShort(s)
        outputStream?.write(byteBuffer.array())
    }

    private fun writeWavHeader(out: FileOutputStream, totalAudioLen: Long) {
        val header = ByteArray(44)
        val totalDataLen = totalAudioLen + 36
        val sampleRate = SAMPLE_RATE.toLong()
        val channels = 1
        val byteRate = SAMPLE_RATE * 2L

        header[0] = 'R'.toByte()
        header[1] = 'I'.toByte()
        header[2] = 'F'.toByte()
        header[3] = 'F'.toByte()
        header[4] = (totalDataLen and 0xff).toByte()
        header[5] = ((totalDataLen shr 8) and 0xff).toByte()
        header[6] = ((totalDataLen shr 16) and 0xff).toByte()
        header[7] = ((totalDataLen shr 24) and 0xff).toByte()
        header[8] = 'W'.toByte()
        header[9] = 'A'.toByte()
        header[10] = 'V'.toByte()
        header[11] = 'E'.toByte()
        header[12] = 'f'.toByte()
        header[13] = 'm'.toByte()
        header[14] = 't'.toByte()
        header[15] = ' '.toByte()
        header[16] = 16
        header[17] = 0
        header[18] = 0
        header[19] = 0
        header[20] = 1
        header[21] = 0
        header[22] = channels.toByte()
        header[23] = 0
        header[24] = (sampleRate and 0xff).toByte()
        header[25] = ((sampleRate shr 8) and 0xff).toByte()
        header[26] = ((sampleRate shr 16) and 0xff).toByte()
        header[27] = ((sampleRate shr 24) and 0xff).toByte()
        header[28] = (byteRate and 0xff).toByte()
        header[29] = ((byteRate shr 8) and 0xff).toByte()
        header[30] = ((byteRate shr 16) and 0xff).toByte()
        header[31] = ((byteRate shr 24) and 0xff).toByte()
        header[32] = 2
        header[33] = 0
        header[34] = 16
        header[35] = 0
        header[36] = 'd'.toByte()
        header[37] = 'a'.toByte()
        header[38] = 't'.toByte()
        header[39] = 'a'.toByte()
        header[40] = (totalAudioLen and 0xff).toByte()
        header[41] = ((totalAudioLen shr 8) and 0xff).toByte()
        header[42] = ((totalAudioLen shr 16) and 0xff).toByte()
        header[43] = ((totalAudioLen shr 24) and 0xff).toByte()
        out.write(header, 0, 44)
    }

    private fun updateWavHeader(file: File) {
        val raf = RandomAccessFile(file, "rw")
        val audioLen = file.length() - 44
        val dataLen = audioLen + 36
        
        raf.seek(4)
        raf.writeByte((dataLen and 0xff).toInt())
        raf.writeByte(((dataLen shr 8) and 0xff).toInt())
        raf.writeByte(((dataLen shr 16) and 0xff).toInt())
        raf.writeByte(((dataLen shr 24) and 0xff).toInt())
        
        raf.seek(40)
        raf.writeByte((audioLen and 0xff).toInt())
        raf.writeByte(((audioLen shr 8) and 0xff).toInt())
        raf.writeByte(((audioLen shr 16) and 0xff).toInt())
        raf.writeByte(((audioLen shr 24) and 0xff).toInt())
        raf.close()
    }

    private fun broadcastState(state: String, filePath: String? = null, durationMs: Long = 0, fileSize: Long = 0) {
        sendBroadcast(Intent(ACTION_STATE_CHANGED).apply {
            putExtra(EXTRA_STATE, state)
            filePath?.let { putExtra(EXTRA_FILE_PATH, it) }
            putExtra(EXTRA_DURATION_MS, durationMs)
            putExtra(EXTRA_FILE_SIZE, fileSize)
            setPackage(packageName)
        })
    }

    private fun stopEngineInternal() {
        porcupine?.delete()
        porcupine = null
        audioRecord?.stop()
        audioRecord?.release()
        audioRecord = null
    }

    private fun extractAsset(name: String): String {
        val file = File(filesDir, name)
        if (!file.exists()) {
            assets.open(name).use { input ->
                file.outputStream().use { output -> input.copyTo(output) }
            }
        }
        return file.absolutePath
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val serviceChannel = NotificationChannel(CHANNEL_ID, "Hands-Free Service", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(serviceChannel)
        }
    }

    private fun buildNotification(text: String): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("PenguinScribe Hands-Free")
            .setContentText(text)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        isRunning.set(false)
        super.onDestroy()
    }
}
