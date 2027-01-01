// Turns the shared files in ../data into files the app can load. Run by npm.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { parse } from "smol-toml";
import { learn, pack } from "../src/learned.js";

const root = new URL("../../data/", import.meta.url);
const read = (path) => parse(readFileSync(new URL(path, root), "utf8"));

const rules = read("rules.toml").rule;
const brands = read("brands.toml").brand;
const { source: sources, company_list: lists } = read("sources.toml");
const question = readFileSync(new URL("ai_question.txt", root), "utf8").trim();
const countries = read("report.toml").country;
const languages = {};
for (const file of readdirSync(new URL("languages/", root)).filter((f) => f.endsWith(".toml")).sort()) {
  languages[file.slice(0, -5)] = read("languages/" + file);
}

writeFileSync(
  new URL("../src/data.js", import.meta.url),
  "// Made by scripts/data.mjs. Change the files in ../data instead.\n" +
    `export const RULES = ${JSON.stringify(rules)};\nexport const BRANDS = ${JSON.stringify(brands)};\n` +
    `export const INSTRUCTIONS = ${JSON.stringify(question)};\n` +
    // In English, to tell the AI what the person already sees
    `export const REASONS = ${JSON.stringify(languages.en.reasons)};\nexport const ADVICE = ${JSON.stringify(languages.en.advice)};\n` +
    `export const SOURCES = ${JSON.stringify(sources)};\nexport const COMPANY_LISTS = ${JSON.stringify(lists)};\n`,
);
const questions = rules.filter((r) => r.ask !== false).map((r) => r.name);
writeFileSync(new URL("../public/texts.json", import.meta.url), JSON.stringify({ languages, countries, questions }));

// Our own small model learns from the examples and the test messages, but never from try_ai_messages.toml
const examples = JSON.parse(readFileSync(new URL("examples.json", root), "utf8"));
const groups = Object.entries(read("try_messages.toml"));
const rows = [
  ...groups.flatMap(([name, messages]) => messages.map((m) => [m, name.startsWith("scam")])),
  ...examples.scam.map((m) => [m, true]), ...examples.normal.map((m) => [m, false]),
];
writeFileSync(
  new URL("../src/model.js", import.meta.url),
  "// Made by scripts/data.mjs. Change the files in ../data instead.\n" +
    `export const MODEL = ${JSON.stringify(pack(learn(rows)))};\nexport const NORMAL = ${JSON.stringify(rows.filter((r) => !r[1]).map((r) => r[0]))};\n`,
);
