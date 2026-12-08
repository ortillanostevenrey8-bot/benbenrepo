const pdfParse = require("pdf-parse");
const { segmentsFromText } = require("./rag");

async function extractDocument(extension, buffer, parsePdf = pdfParse) {
  if (extension === ".pdf") {
    if (buffer.subarray(0, 5).toString() !== "%PDF-") {
      throw new Error("This file is not a valid PDF.");
    }

    const pages = [];
    const result = await parsePdf(buffer, {
      pagerender: async (pageData) => {
        const textContent = await pageData.getTextContent();
        let lastY;
        const text = textContent.items
          .map((item) => {
            const y = item.transform?.[5];
            const separator = lastY !== undefined && y !== lastY ? "\n" : " ";
            lastY = y;
            return `${separator}${item.str || ""}`;
          })
          .join("")
          .trim();
        const pageNumber = pages.length + 1;
        pages.push({ section: `Page ${pageNumber}`, pageNumber, text });
        return text;
      },
    });

    return pages.length ? pages : segmentsFromText(result.text);
  }

  try {
    return segmentsFromText(new TextDecoder("utf-8", { fatal: true }).decode(buffer));
  } catch {
    throw new Error("This file does not contain supported UTF-8 text.");
  }
}

module.exports = { extractDocument };
