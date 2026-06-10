package com.penguinscribe.nativeapp.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.app.NotificationCompat
import com.penguinscribe.nativeapp.R
import java.util.Locale

class HandsFreeCommandService : Service() {

    private var recognizer: SpeechRecognizer? = null
    private var running = false
    private val handler = Handler(Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
        startForeground(NOTIFICATION_ID, buildNotification("Listening for start/stop/finish"))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSelfSafely()
                return START_NOT_STICKY
            }
            ACTION_START, null -> {
                if (!running) {
                    running = true
                    startRecognizerLoop()
                    sendStatus("listener-started")
                }
            }
        }
        return START_STICKY
    }

    private fun startRecognizerLoop() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            sendError("speech-not-available")
            return
        }

        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this)
        }

        val listenIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        }

        recognizer?.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) = Unit
            override fun onBeginningOfSpeech() = Unit
            override fun onRmsChanged(rmsdB: Float) = Unit
            override fun onBufferReceived(buffer: ByteArray?) = Unit
            override fun onEndOfSpeech() = Unit
            override fun onEvent(eventType: Int, params: Bundle?) = Unit

            override fun onError(error: Int) {
                if (!running) return
                val reason = when (error) {
                    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "recognizer-busy"
                    SpeechRecognizer.ERROR_NO_MATCH -> "no-match"
                    SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "speech-timeout"
                    SpeechRecognizer.ERROR_NETWORK -> "network"
                    SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network-timeout"
                    SpeechRecognizer.ERROR_SERVER -> "server"
                    SpeechRecognizer.ERROR_AUDIO -> "audio"
                    SpeechRecognizer.ERROR_CLIENT -> "client"
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permission"
                    else -> "unknown"
                }
                if (reason != "no-match" && reason != "speech-timeout") {
                    sendError(reason)
                }
                scheduleRestart(listenIntent)
            }

            override fun onResults(results: Bundle?) {
                handleResultBundle(results)
                scheduleRestart(listenIntent)
            }

            override fun onPartialResults(partialResults: Bundle?) {
                handleResultBundle(partialResults)
            }
        })

        try {
            recognizer?.startListening(listenIntent)
        } catch (_: Exception) {
            sendError("start-listening-failed")
            scheduleRestart(listenIntent)
        }
    }

    private fun handleResultBundle(bundle: Bundle?) {
        val matches = bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: return
        val confidenceScores = bundle.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)

        for (index in matches.indices) {
            val text = matches[index].lowercase(Locale.US)
            val command = parseCommand(text) ?: continue
            val confidence = confidenceScores?.getOrNull(index) ?: 1f
            if (confidence >= CONFIDENCE_THRESHOLD) {
                sendCommand(command, text, confidence)
                return
            }
        }
    }

    private fun parseCommand(text: String): String? {
        val normalized = text
            .replace(Regex("[^a-z\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

        if (normalized.isBlank()) return null
        val words = normalized.split(" ")
        val last = words.lastOrNull() ?: return null

        if (last == "start" || last == "begin" || last == "record" || last == "go" || last == "resume" || last == "continue") return "start"
        if (last == "stop" || last == "pause" || last == "hold" || last == "wait") return "stop"
        if (last == "finish" || last == "done" || last == "end" || last == "complete" || last == "save") return "finish"

        if (words.size >= 2) {
            val pair = "${words[words.size - 2]} $last"
            if (pair == "start recording" || pair == "begin recording" || pair == "start now") return "start"
            if (pair == "stop recording" || pair == "pause recording" || pair == "stop now") return "stop"
            if (pair == "finish recording" || pair == "done recording" || pair == "end recording" || pair == "save recording" || pair == "finish report") return "finish"
        }

        return null
    }

    private fun scheduleRestart(listenIntent: Intent) {
        if (!running) return
        handler.postDelayed({
            if (!running) return@postDelayed
            try {
                recognizer?.cancel()
                recognizer?.startListening(listenIntent)
            } catch (_: Exception) {
                sendError("restart-failed")
            }
        }, 250)
    }

    private fun sendCommand(command: String, transcript: String, confidence: Float) {
        sendBroadcast(Intent(ACTION_COMMAND).apply {
            setPackage(packageName)
            putExtra(EXTRA_COMMAND, command)
            putExtra(EXTRA_TRANSCRIPT, transcript)
            putExtra(EXTRA_CONFIDENCE, confidence)
        })
    }

    private fun sendStatus(status: String) {
        sendBroadcast(Intent(ACTION_STATUS).apply {
            setPackage(packageName)
            putExtra(EXTRA_STATUS, status)
        })
    }

    private fun sendError(error: String) {
        sendBroadcast(Intent(ACTION_ERROR).apply {
            setPackage(packageName)
            putExtra(EXTRA_ERROR, error)
        })
    }

    private fun stopSelfSafely() {
        running = false
        try {
            recognizer?.cancel()
            recognizer?.destroy()
        } catch (_: Exception) {
        }
        recognizer = null
        sendStatus("listener-stopped")
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        stopSelfSafely()
        super.onDestroy()
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Hands-Free Commands",
                NotificationManager.IMPORTANCE_LOW
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(content: String): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("PenguinScribe Hands-Free")
            .setContentText(content)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    companion object {
        const val ACTION_START = "com.penguin.scribe.handsfree.START"
        const val ACTION_STOP = "com.penguin.scribe.handsfree.STOP"

        const val ACTION_COMMAND = "com.penguin.scribe.handsfree.COMMAND"
        const val ACTION_STATUS = "com.penguin.scribe.handsfree.STATUS"
        const val ACTION_ERROR = "com.penguin.scribe.handsfree.ERROR"

        const val EXTRA_COMMAND = "extra_command"
        const val EXTRA_TRANSCRIPT = "extra_transcript"
        const val EXTRA_CONFIDENCE = "extra_confidence"
        const val EXTRA_STATUS = "extra_status"
        const val EXTRA_ERROR = "extra_error"

        private const val CHANNEL_ID = "hands_free_commands"
        private const val NOTIFICATION_ID = 10141
        private const val CONFIDENCE_THRESHOLD = 0.55f
    }
}
