export interface RagChunk {
  id?: number;
  documentId: string;
  filename: string;
  section: string;
  pageNumber: number | null;
  content: string;
  keywords: string[];
  vectorDistance?: number;
}

export interface ContentChunk {
  section: string;
  pageNumber: number | null;
  content: string;
  keywords: string[];
}

const CHUNK_SIZE = 1400;
const CHUNK_OVERLAP = 180;
const MAX_VECTOR_DISTANCE = 0.65;
const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could",
  "did", "do", "does", "for", "from", "had", "has", "have", "how", "i",
  "if", "in", "into", "is", "it", "its", "may", "me", "my", "of", "on",
  "or", "our", "please", "should", "so", "than", "that", "the", "their",
  "them", "there", "these", "they", "this", "those", "to", "was", "we",
  "were", "what", "when", "where", "which", "who", "why", "will", "with",
  "would", "you", "your",
]);

export function tokenize(value: string): string[] {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.filter((word) => word.length > 1 && !STOP_WORDS.has(word)) || [];
}

export function getSearchTerms(value: string): string[] {
  return [...new Set(tokenize(value))];
}

export function segmentsFromText(text: string) {
  let section = "Document";
  let lines: string[] = [];
  const segments: Array<{ section: string; text: string }> = [];
  const flush = () => {
    const content = lines.join("\n").trim();
    if (content) segments.push({ section, text: content });
    lines = [];
  };

  text.split(/\r?\n/).forEach((line) => {
    const heading = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (heading) {
      flush();
      section = heading[1].trim();
    } else if (line.trim()) {
      lines.push(line);
    } else {
      flush();
    }
  });
  flush();
  return segments;
}

export function chunkSegments(
  segments: Array<{ section?: string; pageNumber?: number; text: string }>
): ContentChunk[] {
  const groupedSegments: Array<{
    section: string;
    pageNumber: number | null;
    text: string;
  }> = [];
  segments.forEach((segment) => {
    const text = String(segment.text || "").trim();
    if (!text) return;
    const pageNumber = Number.isInteger(segment.pageNumber) ? segment.pageNumber! : null;
    const previous = groupedSegments[groupedSegments.length - 1];
    if (previous && previous.section === segment.section && previous.pageNumber === pageNumber) {
      previous.text += `\n${text}`;
    } else {
      groupedSegments.push({
        section: segment.section || "Document",
        pageNumber,
        text,
      });
    }
  });

  const chunks: ContentChunk[] = [];
  groupedSegments.forEach(({ section, pageNumber, text }) => {
    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + CHUNK_SIZE, text.length);
      if (end < text.length) {
        const breakAt = Math.max(text.lastIndexOf("\n", end), text.lastIndexOf(" ", end));
        if (breakAt > start + CHUNK_SIZE * 0.6) end = breakAt;
      }
      const content = text.slice(start, end).trim();
      if (content) {
        chunks.push({
          section,
          pageNumber,
          content,
          keywords: [...new Set(tokenize(content))].slice(0, 120),
        });
      }
      if (end >= text.length) break;
      start = Math.max(start + 1, end - CHUNK_OVERLAP);
    }
  });
  return chunks;
}

export function rankChunks(chunks: RagChunk[], question: string, limit = 6): RagChunk[] {
  const queryTerms = getSearchTerms(question);
  if (!queryTerms.length) return [];
  const normalizedQuestion = question.normalize("NFKC").toLowerCase().trim();

  return chunks
    .map((chunk) => {
      const keywords = new Set(chunk.keywords || tokenize(chunk.content));
      const matchedTerms = queryTerms.filter((term) => keywords.has(term));
      if (!matchedTerms.length) return null;
      const phraseMatch = normalizedQuestion.length > 3
        && chunk.content.normalize("NFKC").toLowerCase().includes(normalizedQuestion);
      return {
        ...chunk,
        score: matchedTerms.length / queryTerms.length + (phraseMatch ? 0.5 : 0),
      };
    })
    .filter((chunk): chunk is RagChunk & { score: number } =>
      chunk !== null && chunk.score >= 0.2
    )
    .sort((first, second) => second.score - first.score)
    .slice(0, limit);
}

export function rankVectorChunks(chunks: RagChunk[], limit = 6): RagChunk[] {
  return chunks
    .filter((chunk) =>
      Number.isFinite(chunk.vectorDistance)
      && (chunk.vectorDistance as number) <= MAX_VECTOR_DISTANCE
    )
    .sort((first, second) =>
      (first.vectorDistance as number) - (second.vectorDistance as number)
    )
    .slice(0, limit);
}

export function isCompanySpecificQuestion(question: string): boolean {
  return /\b(walastik|company|customer|installation|install|coverage|billing|account|service|policy|plan|price|pricing|fee|branch|technician|router|internet connection|our service)\b/i
    .test(question);
}
