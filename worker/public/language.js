// Guesses the language of a message from its letters, for when the AI was not needed.
export function guessLanguage(message) {
  const count = (letters) => (message.match(letters) ?? []).length;
  const scripts = {
    bengali: count(/[\u0980-\u09ff]/g),
    devanagari: count(/[\u0900-\u097f]/g),
    arabic: count(/[\u0600-\u06ff]/g),
  };
  const [script, letters] = Object.entries(scripts).sort((a, b) => b[1] - a[1])[0];
  if (letters < 4) return null; // English letters: could be many languages
  if (script === "bengali") return "bn";
  if (script === "arabic") return /[ٹڈڑےںھہگپچ]/.test(message) ? "ur" : "ar";
  // Nepali and Hindi share letters, so look for common Nepali word parts
  return /(छ|छन्|छु|छौं|छैन|लाई|भयो|माग्यो|गर्यो|गर्नु|गर्न|हुन्)(?=[\s।,.?!]|$)|नुहोस्|नुस्|मेरो|तपाईं/.test(message) ? "ne" : "hi";
}

/** Finds a voice on this device. A Hindi voice can read Nepali, because they share letters. */
export function findVoice(voices, code) {
  const speaks = (c) => voices.find((v) => new RegExp(`^${c}([-_]|$)`, "i").test(v.lang));
  return speaks(code) ?? (code === "ne" ? speaks("hi") : undefined);
}
