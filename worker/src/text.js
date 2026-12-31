// Cleans up tricks scammers use to hide words, such as look-alike letters.

// Russian and Greek letters that look the same as English ones
const FROM = [..."аеорсухіјѕԁһοαν"];
const TO = [..."aeopcyxijsdhoav"];
const LOOKALIKES = new Map(FROM.map((letter, i) => [letter, TO[i]]));
export const plain = (text) => Array.from(text, (c) => LOOKALIKES.get(c) ?? c).join("");

const INVISIBLE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g;
export const removeInvisible = (text) => text.replace(INVISIBLE, "");

export const normalize = (message) =>
  plain(removeInvisible(message.normalize("NFKC")).toLowerCase().replaceAll("\u2019", "'"));

const COMMON_ENGLISH = new Set(
  ("a an the is are was were be to of in on for and or not no this that it i me my you your we our " +
    "they he she his her with from at by as if have has had do does did can will please hi hello dear " +
    "send pay click call called asked account bank now today free win won job message money get").split(" "),
);

/** False when the message does not look like English. */
export function understands(text) {
  const words = text.match(/\p{L}+/gu) ?? [];
  return words.length < 2 || words.some((word) => COMMON_ENGLISH.has(word));
}
