import { deadline, type AlertStatus, type Running } from './clock';

// No navegador, o som depende da página ativa. O contexto é liberado no gesto do aluno.
export const allowExactAlarm = async () => false;
let audio: AudioContext | undefined;
const alarms = new Map<string, ReturnType<typeof setTimeout>>();
export async function updateAlert(id: string, active: Running | null, ask: boolean): Promise<AlertStatus> {
  clearTimeout(alarms.get(id));
  alarms.delete(id);
  if (ask && typeof AudioContext !== 'undefined') {
    audio ??= new AudioContext();
    void audio.resume().catch(() => undefined);
  }
  const at = deadline(active);
  if (at !== null && at > Date.now()) {
    alarms.set(id, setTimeout(() => {
      alarms.delete(id);
      if (!audio || audio.state !== 'running') return;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = 880;
      gain.gain.value = 0.2;
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.65);
      tone.connect(gain).connect(audio.destination);
      tone.start();
      tone.stop(audio.currentTime + 0.65);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
    }, at - Date.now()));
  }
  return 'ready';
}
