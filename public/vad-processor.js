class VadProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channel = input[0];
    let sum = 0;
    let peak = 0;

    for (let i = 0; i < channel.length; i += 1) {
      const sample = channel[i];
      const abs = Math.abs(sample);
      sum += sample * sample;
      if (abs > peak) peak = abs;
    }

    const rms = Math.sqrt(sum / channel.length);
    this.port.postMessage({ rms, peak });
    return true;
  }
}

registerProcessor("vad-processor", VadProcessor);
