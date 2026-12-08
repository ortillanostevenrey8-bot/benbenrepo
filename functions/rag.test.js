const test = require("node:test");
const assert = require("node:assert/strict");
const {
  chunkSegments,
  getSearchTerms,
  isCompanySpecificQuestion,
  rankChunks,
  rankVectorChunks,
  segmentsFromText,
} = require("./rag");

test("splits text into overlapping chunks and keeps section labels", () => {
  const chunks = chunkSegments(segmentsFromText(
    `# Router setup\n${"Configure the router safely. ".repeat(100)}`
  ));

  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.section === "Router setup"));
  assert.ok(chunks.every((chunk) => chunk.keywords.includes("router")));
  assert.ok(chunks[0].content.includes(chunks[1].content.slice(0, 100)));
});

test("ranks matching chunks and excludes irrelevant content", () => {
  const chunks = chunkSegments([
    { section: "Setup", text: "Reset the ZTE router password in the Wi-Fi settings." },
    { section: "Billing", text: "Office hours are Monday through Friday." },
  ]);

  const results = rankChunks(chunks, "How can I reset my ZTE router password?");

  assert.equal(results.length, 1);
  assert.equal(results[0].section, "Setup");
  assert.deepEqual(getSearchTerms("the and is"), []);
});

test("keeps PDF page numbers on the chunks extracted from each page", () => {
  const chunks = chunkSegments([
    { section: "Page 1", pageNumber: 1, text: "Installation request details." },
    { section: "Page 2", pageNumber: 2, text: "Customers must submit an installation request." },
  ]);

  assert.deepEqual(chunks.map((chunk) => chunk.pageNumber), [1, 2]);
  assert.equal(chunks[1].section, "Page 2");
});

test("ranks nearest chunks across multiple documents and drops distant matches", () => {
  const chunks = rankVectorChunks([
    { documentId: "doc-1", filename: "Policies.pdf", vectorDistance: 0.18 },
    { documentId: "doc-2", filename: "Requests.csv", vectorDistance: 0.31 },
    { documentId: "doc-3", filename: "Unrelated.md", vectorDistance: 0.8 },
  ], 6, 0.65);

  assert.deepEqual(chunks.map((chunk) => chunk.documentId), ["doc-1", "doc-2"]);
});

test("recognizes company-specific questions that need document evidence", () => {
  assert.equal(isCompanySpecificQuestion("What is required before installation?"), true);
  assert.equal(isCompanySpecificQuestion("How does photosynthesis work?"), false);
});
