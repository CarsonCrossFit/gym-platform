import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { csvCell, toCsv, makeZip, crc32 } from "../src/lib/zip.ts";

test("CSV cells: quoting, JSON, empty, and formulas defused", () => {
  assert.equal(csvCell(null), "");
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"');
  assert.equal(csvCell("two\nlines"), '"two\nlines"');
  assert.equal(csvCell({ a: 1 }), '"{""a"":1}"');
  assert.equal(csvCell(1999), "1999");
  assert.equal(csvCell(-5), "-5");
  assert.equal(csvCell("-5"), "-5");
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("+1 310"), "'+1 310");
  assert.equal(csvCell("@me"), "'@me");
});

test("toCsv keeps every column it sees and drops secret ones", () => {
  const { csv, cols } = toCsv([{ id: 1, name: "A", report_token: "x" }, { id: 2, phone: "310" }], (c) => c.endsWith("token"));
  assert.deepEqual(cols, ["id", "name", "phone"]);
  assert.equal(csv, "﻿id,name,phone\r\n1,A,\r\n2,,310\r\n");
});

test("zip files can be read back", () => {
  const zip = makeZip([{ name: "a.csv", data: "id\r\n1\r\n" }, { name: "README.txt", data: "hello ".repeat(200) }]);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  // walk the local headers
  let at = 0; const out: Record<string, string> = {};
  while (zip.readUInt32LE(at) === 0x04034b50) {
    const size = zip.readUInt32LE(at + 18), raw = zip.readUInt32LE(at + 22), n = zip.readUInt16LE(at + 26);
    const name = zip.subarray(at + 30, at + 30 + n).toString();
    const body = inflateRawSync(zip.subarray(at + 30 + n, at + 30 + n + size));
    assert.equal(body.length, raw);
    assert.equal(zip.readUInt32LE(at + 14), crc32(body));
    out[name] = body.toString();
    at += 30 + n + size;
  }
  assert.deepEqual(Object.keys(out), ["a.csv", "README.txt"]);
  assert.equal(out["a.csv"], "id\r\n1\r\n");
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
  assert.equal(zip.readUInt16LE(zip.length - 12), 2);
});

test("crc32 matches the standard check value", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
});
