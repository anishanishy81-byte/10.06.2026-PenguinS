class RealtimePcmWorkletProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0]) {
      // Clone channel data so transfer does not reference mutable engine buffers.
      this.port.postMessage(new Float32Array(input[0]));
    }
    return true;
  }
}

registerProcessor("realtime-pcm-worklet", RealtimePcmWorkletProcessor);
