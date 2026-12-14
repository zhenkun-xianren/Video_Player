import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const root = process.argv[2];
const { BatchTranslator, TranslatorBacking } = await import(
  pathToFileURL(join(root, "bergamot", "translator.js")).href
);
const paths = {
  "zh-en": {
    model: "model.zhen.intgemm.alphas.bin",
    shortlist: "lex.50.50.zhen.s2t.bin",
    vocabs: ["vocab.zhen.spm"],
  },
  "en-ja": {
    model: "model.enja.intgemm.alphas.bin",
    shortlist: "lex.50.50.enja.s2t.bin",
    vocabs: ["srcvocab.enja.spm", "trgvocab.enja.spm"],
  },
};

class LocalModels extends TranslatorBacking {
  async loadModelRegistry() {
    return Object.keys(paths).map(pair => {
      const [from, to] = pair.split("-");
      return { from, to };
    });
  }

  async loadTranslationModel({ from, to }) {
    const pair = from + "-" + to;
    const files = paths[pair];
    const read = async file => {
      const bytes = await readFile(join(root, pair, file));
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    };
    const [model, shortlist, ...vocabs] = await Promise.all([
      files.model, files.shortlist, ...files.vocabs,
    ].map(read));
    return { model, shortlist, vocabs, config: { "gemm-precision": "int8shiftAlphaAll" } };
  }
}

const translator = new BatchTranslator({ workers: 1, batchSize: 1 }, new LocalModels({ cacheSize: 64 }));
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
try {
  for await (const line of input) {
    try {
      const { text } = JSON.parse(line);
      const { target } = await translator.translate({ from: "zh", to: "ja", text });
      process.stdout.write(JSON.stringify({ text: target.text }) + "\n");
    } catch (error) {
      process.stdout.write(JSON.stringify({ error: error.message }) + "\n");
    }
  }
} finally {
  await translator.delete();
}
