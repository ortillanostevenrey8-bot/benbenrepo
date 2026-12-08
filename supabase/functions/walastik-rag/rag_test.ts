import {
  chunkSegments,
  rankChunks,
  rankVectorChunks,
  type RagChunk,
} from "./rag.ts";

Deno.test("chunks retain page citations and overlapping text", () => {
  const chunks = chunkSegments([{
    section: "Page 3",
    pageNumber: 3,
    text: "network installation ".repeat(110),
  }]);

  if (chunks.length < 2) throw new Error("Expected the text to be split into chunks.");
  if (chunks.some((chunk) => chunk.pageNumber !== 3)) {
    throw new Error("Chunk page numbers were not preserved.");
  }
  if (!chunks[1].content.includes(chunks[0].content.slice(-80))) {
    throw new Error("Adjacent chunks did not preserve the configured overlap.");
  }
});

Deno.test("keyword ranking rejects irrelevant chunks", () => {
  const chunks: RagChunk[] = [
    {
      documentId: "doc-a",
      filename: "network.pdf",
      section: "Installation",
      pageNumber: 2,
      content: "Submit an installation request before scheduling service.",
      keywords: ["submit", "installation", "request", "scheduling", "service"],
    },
    {
      documentId: "doc-b",
      filename: "billing.pdf",
      section: "Payments",
      pageNumber: 1,
      content: "Payments are due at the end of the month.",
      keywords: ["payments", "due", "month"],
    },
  ];

  const matches = rankChunks(chunks, "How do I request installation?");
  if (matches.length !== 1 || matches[0].documentId !== "doc-a") {
    throw new Error("Keyword ranking returned unrelated document content.");
  }
});

Deno.test("vector ranking drops results beyond the retrieval threshold", () => {
  const chunks: RagChunk[] = [
    {
      documentId: "near",
      filename: "near.txt",
      section: "Guide",
      pageNumber: null,
      content: "Relevant content",
      keywords: [],
      vectorDistance: 0.3,
    },
    {
      documentId: "far",
      filename: "far.txt",
      section: "Guide",
      pageNumber: null,
      content: "Unrelated content",
      keywords: [],
      vectorDistance: 0.9,
    },
  ];

  const matches = rankVectorChunks(chunks);
  if (matches.length !== 1 || matches[0].documentId !== "near") {
    throw new Error("Vector ranking did not exclude distant results.");
  }
});
