const GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";
const EMBEDDING_DIMENSIONS = 768;
const EMBEDDING_BATCH_SIZE = 50;
const EMBEDDING_CONCURRENCY = 3;

async function requestEmbeddingBatch(texts, taskType, apiKey, fetchImpl) {
  const response = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBEDDING_MODEL}:batchEmbedContents`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model: `models/${GEMINI_EMBEDDING_MODEL}`,
          content: { parts: [{ text }] },
          taskType,
          outputDimensionality: EMBEDDING_DIMENSIONS,
        })),
      }),
      signal: AbortSignal.timeout(60000),
    }
  );
  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      `Gemini embedding request failed (${response.status}): ${data?.error?.message || "Unknown error"}`
    );
  }

  const embeddings = data?.embeddings?.map((result) => result.values);
  if (
    embeddings?.length !== texts.length
    || embeddings.some((vector) =>
      !Array.isArray(vector)
      || vector.length !== EMBEDDING_DIMENSIONS
      || vector.some((value) => !Number.isFinite(value))
    )
  ) {
    throw new Error("Gemini returned an invalid embedding response.");
  }

  return embeddings;
}

async function generateEmbeddings(
  texts,
  { taskType, apiKey, fetchImpl = fetch } = {}
) {
  if (!Array.isArray(texts) || texts.some((text) => typeof text !== "string" || !text.trim())) {
    throw new TypeError("Embedding inputs must be non-empty text.");
  }
  if (!["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY"].includes(taskType)) {
    throw new TypeError("A supported retrieval embedding task type is required.");
  }
  if (typeof apiKey !== "string" || !apiKey) {
    throw new Error("The Gemini API key is not configured.");
  }
  if (texts.length === 0) return [];

  const results = [];
  const batchGroupSize = EMBEDDING_BATCH_SIZE * EMBEDDING_CONCURRENCY;
  for (let offset = 0; offset < texts.length; offset += batchGroupSize) {
    const group = texts.slice(offset, offset + batchGroupSize);
    const batches = [];
    for (let batchOffset = 0; batchOffset < group.length; batchOffset += EMBEDDING_BATCH_SIZE) {
      batches.push(group.slice(batchOffset, batchOffset + EMBEDDING_BATCH_SIZE));
    }
    const groupResults = await Promise.all(
      batches.map((batch) => requestEmbeddingBatch(batch, taskType, apiKey, fetchImpl))
    );
    results.push(...groupResults.flat());
  }

  return results;
}

module.exports = {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_BATCH_SIZE,
  GEMINI_EMBEDDING_MODEL,
  generateEmbeddings,
};
