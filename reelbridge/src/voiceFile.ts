// Match the local mixer's format without depending on any encoder on the user's device.
export function asMonoWave(audio: AudioBuffer) {
  const samples = audio.length,
    channels = audio.numberOfChannels;
  const bytes = new ArrayBuffer(44 + samples * 2),
    view = new DataView(bytes);
  const id = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++)
      view.setUint8(offset + i, s.charCodeAt(i));
  };
  const u16 = (offset: number, v: number) => view.setUint16(offset, v, true);
  const u32 = (offset: number, v: number) => view.setUint32(offset, v, true);
  id(0, "RIFF");
  u32(4, 36 + samples * 2);
  id(8, "WAVE");
  id(12, "fmt ");
  u32(16, 16);
  u16(20, 1);
  u16(22, 1);
  u32(24, audio.sampleRate);
  u32(28, audio.sampleRate * 2);
  u16(32, 2);
  u16(34, 16);
  id(36, "data");
  u32(40, samples * 2);
  const inputs = Array.from({ length: channels }, (_, i) =>
    audio.getChannelData(i),
  );
  let peak = 0;
  for (let i = 0; i < samples; i++) {
    let sample = 0;
    for (let c = 0; c < channels; c++) sample += inputs[c][i];
    sample = Math.max(-1, Math.min(1, sample / channels));
    peak = Math.max(peak, Math.abs(sample));
    view.setInt16(
      44 + i * 2,
      Math.round(sample * (sample < 0 ? 32768 : 32767)),
      true,
    );
  }
  return { bytes, peak };
}

export async function voiceFile(blob: Blob) {
  if (!blob.size) throw Error("没有录到声音，请检查麦克风后重试。");
  const mixer = new OfflineAudioContext(1, 1, 24000);
  const decoded = await mixer.decodeAudioData(await blob.arrayBuffer());
  if (decoded.duration < 0.12)
    throw Error("这次录音不足 0.12 秒，请重新录制。");
  const { bytes, peak } = asMonoWave(decoded);
  if (peak < 0.0001)
    throw Error("录音没有可听见的声音，请检查麦克风或取消静音后重试。");
  return new File([bytes], "voice-" + Date.now() + ".wav", {
    type: "audio/wav",
  });
}

export function deviceIssue(reason: unknown) {
  if (reason instanceof DOMException) {
    if (["NotAllowedError", "SecurityError"].includes(reason.name))
      return "没有获得麦克风权限。可以在浏览器的网站设置中允许，或直接导入录音。";
    if (["NotFoundError", "OverconstrainedError"].includes(reason.name))
      return "没有找到可用的麦克风。请连接设备，或改用音频文件。";
    if (reason.name === "EncodingError")
      return "没有录到可解码的声音，请稍等片刻再开始录音，或导入已有文件。";
    if (reason.name === "NotReadableError")
      return "无法读取麦克风，请检查设备是否被占用。也可以导入本地录音。";
    return "录音未完成，请重试或切换到导入文件。";
  }
  return reason instanceof Error ? reason.message : "录音未完成，请重试。";
}
