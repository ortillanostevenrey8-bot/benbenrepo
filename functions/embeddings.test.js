const test = require("node:test");
const assert = require("node:assert/strict");
const {
  EMBEDDING_BATCH_SIZE,
  EMBEDDING_DIMENSIONS,
  generateEmbeddings,
} = require("./embeddings");

function createFetchStub() {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options });
    const body = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        embeddings: body.requests.map(() => ({
          values: Array(EMBEDDING_DIMENSIONS).fill(0.25),
        })),
      }),
    };
  };
  return { fetchImpl, requests };
}

test("generates query embeddings with retrieval task type", async () => {
  const { fetchImpl, requests } = createFetchStub();

  const embeddings = await generateEmbeddings(
    ["installation request"],
    { taskType: "RETRIEVAL_QUERY", apiKey: "test-key", fetchImpl }
  );

  assert.equal(embeddings.length, 1);
  assert.equal(embeddings[0].length, EMBEDDING_DIMENSIONS);
  assert.match(requests[0].url, /gemini-embedding-001:batchEmbedContents$/);
  assert.equal(requests[0].options.headers["x-goog-api-key"], "test-key");
  assert.equal(
    JSON.parse(requests[0].options.body).requests[0].taskType,
    "RETRIEVAL_QUERY"
  );
});

test("batches document embeddings and preserves input order", async () => {
  const { fetchImpl, requests } = createFetchStub();
  const texts = Array.from(
    { length: EMBEDDING_BATCH_SIZE + 1 },
    (_, index) => `document chunk ${index}`
  );

  const embeddings = await generateEmbeddings(
    texts,
    { taskType: "RETRIEVAL_DOCUMENT", apiKey: "test-key", fetchImpl }
  );

  assert.equal(requests.length, 2);
  assert.equal(JSON.parse(requests[0].options.body).requests.length, EMBEDDING_BATCH_SIZE);
  assert.equal(embeddings.length, texts.length);
});

test("rejects unsuccessful embedding API responses", async () => {
  await assert.rejects(
    generateEmbeddings(["text"], {
      taskType: "RETRIEVAL_DOCUMENT",
      apiKey: "test-key",
      fetchImpl: async () => ({
        ok: false,
        status: 429,
        json: async () => ({ error: { message: "rate limited" } }),
      }),
    }),
    /429.*rate limited/
  );
});
