package com.penguinscribe.nativeapp.ui

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.penguinscribe.nativeapp.data.UserProfile
import com.penguinscribe.nativeapp.service.HandsFreeRecordingService
import java.io.File
import java.text.SimpleDateFormat
import java.util.Locale

data class MicOption(val id: Int, val name: String)

@Composable
fun RecordPageScreen(
    authViewModel: AuthViewModel,
    idToken: String,
    sessionToken: String?,
    profile: UserProfile
) {
    val context = LocalContext.current
    val audioManager = remember { context.getSystemService(Context.AUDIO_SERVICE) as AudioManager }
    val scrollState = rememberScrollState()
    
    var recordingState by remember { mutableStateOf(HandsFreeRecordingService.STATE_IDLE) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var fileSize by remember { mutableLongStateOf(0L) }
    var lastRecordedFilePath by remember { mutableStateOf<String?>(null) }
    var recordingName by remember { mutableStateOf("") }
    var saveStatus by remember { mutableStateOf<String?>(null) }
    var isSaving by remember { mutableStateOf(false) }
    
    var micOptions by remember { mutableStateOf<List<MicOption>>(emptyList()) }
    var selectedMicId by remember { mutableStateOf<Int?>(-1) }
    var micMenuExpanded by remember { mutableStateOf(false) }

    val hasMicPermission = remember {
        mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
    }

    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        hasMicPermission.value = granted
    }

    val refreshMics = {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val devices = audioManager.getDevices(AudioManager.GET_DEVICES_INPUTS)
            micOptions = devices.map { MicOption(it.id, it.productName.toString().ifBlank { "Microphone ${it.id}" }) }
        }
    }

    DisposableEffect(Unit) {
        val callback = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            object : AudioDeviceCallback() {
                override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) { refreshMics() }
                override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) { refreshMics() }
            }
        } else null

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && callback != null) {
            audioManager.registerAudioDeviceCallback(callback, null)
        }
        refreshMics()
        onDispose {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && callback != null) {
                audioManager.unregisterAudioDeviceCallback(callback)
            }
        }
    }

    DisposableEffect(Unit) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                if (intent?.action == HandsFreeRecordingService.ACTION_STATE_CHANGED) {
                    val state = intent.getStringExtra(HandsFreeRecordingService.EXTRA_STATE) ?: HandsFreeRecordingService.STATE_IDLE
                    recordingState = state
                    if (state == HandsFreeRecordingService.STATE_FINISHED) {
                        lastRecordedFilePath = intent.getStringExtra(HandsFreeRecordingService.EXTRA_FILE_PATH)
                        durationMs = intent.getLongExtra(HandsFreeRecordingService.EXTRA_DURATION_MS, 0L)
                        fileSize = intent.getLongExtra(HandsFreeRecordingService.EXTRA_FILE_SIZE, 0L)
                        recordingName = "Recording ${SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(System.currentTimeMillis())}"
                    }
                }
            }
        }
        val filter = IntentFilter(HandsFreeRecordingService.ACTION_STATE_CHANGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(receiver, filter)
        }
        onDispose { context.unregisterReceiver(receiver) }
    }

    var liveDuration by remember { mutableLongStateOf(0L) }
    LaunchedEffect(recordingState) {
        if (recordingState == HandsFreeRecordingService.STATE_RECORDING) {
            val startTime = System.currentTimeMillis()
            while (recordingState == HandsFreeRecordingService.STATE_RECORDING) {
                liveDuration = (System.currentTimeMillis() - startTime) / 1000
                kotlinx.coroutines.delay(500)
            }
        } else {
            liveDuration = 0
        }
    }

    fun formatFileSize(size: Long): String {
        if (size <= 0) return "0 B"
        val units = arrayOf("B", "KB", "MB", "GB")
        val digitGroups = (Math.log10(size.toDouble()) / Math.log10(1024.0)).toInt()
        return String.format(Locale.US, "%.1f %s", size / Math.pow(1024.0, digitGroups.toDouble()), units[digitGroups])
    }

    fun formatDuration(ms: Long): String {
        val totalSeconds = ms / 1000
        return String.format(Locale.US, "%02d:%02d", totalSeconds / 60, totalSeconds % 60)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.White)
            .verticalScroll(scrollState)
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        // --- HEADER ---
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(modifier = Modifier.size(44.dp), shape = CircleShape, color = Color.Black) {}
            Spacer(modifier = Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(profile.name ?: "Doctor", fontWeight = FontWeight.Bold, color = Color.Black, fontSize = 16.sp)
                Text(profile.tenantName ?: "PenguinScribe", fontSize = 12.sp, color = Color.Gray)
            }
            TextButton(onClick = { authViewModel.signOut() }) {
                Text("Sign Out", color = Color.Gray, fontSize = 12.sp)
            }
        }

        Spacer(modifier = Modifier.height(32.dp))

        if (recordingState == HandsFreeRecordingService.STATE_IDLE && lastRecordedFilePath == null) {
            // --- MIC SELECTION ---
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFF8F8F8)),
                border = BorderStroke(1.dp, Color(0xFFEEEEEE))
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("INPUT DEVICE", fontSize = 10.sp, fontWeight = FontWeight.Black, color = Color.Gray)
                    Box {
                        TextButton(
                            onClick = { micMenuExpanded = true },
                            contentPadding = PaddingValues(0.dp)
                        ) {
                            Text(
                                micOptions.find { it.id == selectedMicId }?.name ?: "System Default Microphone",
                                color = Color.Black,
                                fontWeight = FontWeight.Medium
                            )
                        }
                        DropdownMenu(
                            expanded = micMenuExpanded,
                            onDismissRequest = { micMenuExpanded = false },
                            modifier = Modifier.background(Color.White)
                        ) {
                            DropdownMenuItem(
                                text = { Text("System Default") },
                                onClick = { selectedMicId = -1; micMenuExpanded = false }
                            )
                            micOptions.forEach { mic ->
                                DropdownMenuItem(
                                    text = { Text(mic.name) },
                                    onClick = { selectedMicId = mic.id; micMenuExpanded = false }
                                )
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(32.dp))

            if (!hasMicPermission.value) {
                Button(
                    onClick = { permissionLauncher.launch(Manifest.permission.RECORD_AUDIO) },
                    modifier = Modifier.fillMaxWidth().height(64.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color.Black),
                    shape = RoundedCornerShape(16.dp)
                ) { Text("Enable Microphone", fontWeight = FontWeight.Bold) }
            } else {
                Button(
                    onClick = {
                        saveStatus = null
                        val intent = Intent(context, HandsFreeRecordingService::class.java).apply {
                            putExtra(HandsFreeRecordingService.EXTRA_MIC_ID, selectedMicId)
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            context.startForegroundService(intent)
                        } else {
                            context.startService(intent)
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(64.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color.Black),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Text("Begin Hands-Free Session", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                }
            }
        } else if (recordingState != HandsFreeRecordingService.STATE_IDLE && recordingState != HandsFreeRecordingService.STATE_FINISHED) {
            // --- ACTIVE SESSION CARD ---
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = Color.Black),
                elevation = CardDefaults.cardElevation(defaultElevation = 8.dp)
            ) {
                Column(
                    modifier = Modifier.padding(32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        text = when (recordingState) {
                            HandsFreeRecordingService.STATE_RECORDING -> "LIVE RECORDING"
                            HandsFreeRecordingService.STATE_PAUSED -> "PAUSED"
                            else -> "LISTENING"
                        },
                        color = if (recordingState == HandsFreeRecordingService.STATE_RECORDING) Color.Red else Color.White,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 2.sp,
                        fontSize = 12.sp
                    )
                    
                    Spacer(modifier = Modifier.height(16.dp))
                    
                    Text(
                        text = String.format(Locale.US, "%02d:%02d", liveDuration / 60, liveDuration % 60),
                        fontSize = 72.sp,
                        fontWeight = FontWeight.ExtraLight,
                        color = Color.White
                    )
                    
                    if (recordingState == HandsFreeRecordingService.STATE_LISTENING) {
                        Text("Waiting for \"Start\"", color = Color.Gray, fontSize = 14.sp)
                    }
                }
            }

            Spacer(modifier = Modifier.height(32.dp))

            OutlinedButton(
                onClick = {
                    context.stopService(Intent(context, HandsFreeRecordingService::class.java))
                    recordingState = HandsFreeRecordingService.STATE_IDLE
                },
                modifier = Modifier.fillMaxWidth().height(56.dp),
                border = BorderStroke(1.dp, Color.Black),
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.Black)
            ) { Text("Cancel & End Session") }
        } else if (lastRecordedFilePath != null) {
            // --- RECORDING DETAILS & SAVE CARD ---
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFFAFAFA)),
                border = BorderStroke(1.dp, Color.Black)
            ) {
                Column(modifier = Modifier.padding(24.dp)) {
                    Text("RECORDING COMPLETE", fontWeight = FontWeight.Black, fontSize = 12.sp, letterSpacing = 1.sp)
                    Spacer(modifier = Modifier.height(16.dp))
                    
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column {
                            Text("Duration", fontSize = 12.sp, color = Color.Gray)
                            Text(formatDuration(durationMs), fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text("Size", fontSize = 12.sp, color = Color.Gray)
                            Text(formatFileSize(fileSize), fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        }
                    }
                    
                    Spacer(modifier = Modifier.height(24.dp))
                    
                    Text("FILE NAME", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Color.Gray)
                    OutlinedTextField(
                        value = recordingName,
                        onValueChange = { recordingName = it },
                        modifier = Modifier.fillMaxWidth(),
                        placeholder = { Text("Enter file name...") },
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = Color.Black,
                            unfocusedBorderColor = Color.LightGray
                        ),
                        shape = RoundedCornerShape(8.dp)
                    )
                    
                    Spacer(modifier = Modifier.height(16.dp))
                    
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                val player = MediaPlayer()
                                try {
                                    player.setDataSource(lastRecordedFilePath)
                                    player.prepare()
                                    player.start()
                                } catch (e: Exception) {
                                    saveStatus = "Preview failed"
                                }
                            },
                            modifier = Modifier.weight(1f).height(50.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = Color.DarkGray),
                            shape = RoundedCornerShape(12.dp)
                        ) { Text("Preview") }
                        
                        Button(
                            onClick = {
                                isSaving = true
                                saveStatus = null
                                authViewModel.saveRecording(
                                    idToken = idToken,
                                    sessionToken = sessionToken,
                                    audioFile = File(lastRecordedFilePath!!),
                                    recordingName = recordingName,
                                    durationSeconds = durationMs / 1000.0
                                ) { result ->
                                    isSaving = false
                                    result.onSuccess {
                                        lastRecordedFilePath = null
                                        recordingState = HandsFreeRecordingService.STATE_IDLE
                                        liveDuration = 0
                                        context.stopService(Intent(context, HandsFreeRecordingService::class.java))
                                    }.onFailure { err ->
                                        saveStatus = err.message ?: "Failed to save"
                                    }
                                }
                            },
                            modifier = Modifier.weight(1f).height(50.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = Color.Black),
                            shape = RoundedCornerShape(12.dp),
                            enabled = !isSaving
                        ) {
                            if (isSaving) {
                                CircularProgressIndicator(modifier = Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
                            } else {
                                Text("Save")
                            }
                        }
                    }
                    
                    Spacer(modifier = Modifier.height(12.dp))
                    
                    TextButton(
                        onClick = { 
                            File(lastRecordedFilePath!!).delete()
                            lastRecordedFilePath = null
                            context.stopService(Intent(context, HandsFreeRecordingService::class.java))
                            recordingState = HandsFreeRecordingService.STATE_IDLE
                            liveDuration = 0
                        },
                        modifier = Modifier.fillMaxWidth(),
                        enabled = !isSaving
                    ) { Text("Discard", color = Color.Red) }

                    if (saveStatus != null) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(saveStatus!!, color = Color.Red, fontSize = 12.sp)
                    }
                }
            }
        }
        
        Spacer(modifier = Modifier.height(40.dp))
    }
}
