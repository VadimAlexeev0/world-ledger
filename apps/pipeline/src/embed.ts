export const EMBEDDING_MODEL = "@cf/baai/bge-m3";

const EMBED_BATCH = 50;
const MAX_EMBED_CHARS = 2000;

export const embed = async (ai: Ai, texts: string[]): Promise<number[][]> => {
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const batch = texts
      .slice(i, i + EMBED_BATCH)
      .map((t) => t.slice(0, MAX_EMBED_CHARS));
    // oxlint-disable-next-line no-await-in-loop -- batches are sequential to stay within Workers AI limits
    const output = (await ai.run(EMBEDDING_MODEL, {
      text: batch,
      truncate_inputs: true,
    })) as { data?: number[][] };
    if (!output.data || output.data.length !== batch.length) {
      throw new Error("Embedding model returned no vectors");
    }
    vectors.push(...output.data);
  }
  return vectors;
};

export const embedOne = async (ai: Ai, text: string): Promise<number[]> => {
  const [vector] = await embed(ai, [text]);
  if (!vector) {
    throw new Error("Embedding model returned no vector");
  }
  return vector;
};
