const test = require("node:test");
const assert = require("node:assert/strict");
const { extractDocument } = require("./document-extraction");

test("extracts every PDF page and preserves page numbers", async () => {
  const parsePdf = async (_buffer, options) => {
    for (const [pageNumber, text] of [
      [1, "Customers submit an installation request."],
      [2, "before scheduling the installation."],
      [3, "Contact support for assistance."],
    ]) {
      await options.pagerender({
        getTextContent: async () => ({
          items: [{ str: text, transform: [1, 0, 0, 1, 0, pageNumber] }],
        }),
      });
    }
    return { text: "" };
  };

  const segments = await extractDocument(
    ".pdf",
    Buffer.from("%PDF-test"),
    parsePdf
  );

  assert.deepEqual(segments.map((segment) => segment.pageNumber), [1, 2, 3]);
  assert.match(segments[1].text, /before scheduling/);
});

test("extracts TXT, Markdown headings, and all CSV rows as UTF-8 text", async () => {
  const text = await extractDocument(".txt", Buffer.from("Plain text contents."));
  const markdown = await extractDocument(
    ".md",
    Buffer.from("# Policy\nSubmit the request first.")
  );
  const csv = await extractDocument(
    ".csv",
    Buffer.from("customer,request\nAda,installation\nBo,billing")
  );

  assert.equal(text[0].text, "Plain text contents.");
  assert.equal(markdown[0].section, "Policy");
  assert.match(csv[0].text, /Ada,installation/);
  assert.match(csv[0].text, /Bo,billing/);
});

test("rejects malformed PDFs and non-UTF-8 text", async () => {
  await assert.rejects(
    extractDocument(".pdf", Buffer.from("not a PDF")),
    /not a valid PDF/
  );
  await assert.rejects(
    extractDocument(".txt", Buffer.from([0xff])),
    /supported UTF-8 text/
  );
});
