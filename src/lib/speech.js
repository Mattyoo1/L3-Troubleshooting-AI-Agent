export const canSpeak = () => 'speechSynthesis' in window;
export const Recognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;

export function speak(text, bcp, rate = 0.95) {
  if (!canSpeak()) return;
  const s = window.speechSynthesis;
  s.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = bcp; u.rate = rate;
  const voice = s.getVoices().find((v) => v.lang.replace('_', '-') === bcp);
  if (voice) u.voice = voice;
  s.speak(u);
}
