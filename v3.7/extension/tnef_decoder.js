/*
 * tnef_decoder.js — LookOut Modern
 *
 * Adapted from LookOut v1.2.15 by Aron Rubin.
 * Original code: Copyright (C) 2007-2010 Aron Rubin <arubin@atl.lmco.com>
 * Adaptation for Thunderbird WebExtension (Manifest V2) by Luis / 2026.
 *
 * Removes all XPCOM/XUL dependencies. Uses only standard ES6+ JS APIs.
 * Requires mapi_props.js to be loaded first.
 */

"use strict";

// ───────────────────────────────────────────────────────────────────────────────
// ByteStream — replaces the XPCOM nsIBinaryInputStream used in the original
// ───────────────────────────────────────────────────────────────────────────────

class ByteStream {
  constructor(uint8Array) {
    this.data = uint8Array;
    this.pos  = 0;
  }

  /** Read a single byte as a number. */
  read8() {
    if (this.pos >= this.data.length) return 0;
    return this.data[this.pos++];
  }

  /** Read n bytes and return a Uint8Array slice. */
  readByteArray(n) {
    const slice = this.data.slice(this.pos, this.pos + n);
    this.pos += n;
    return slice; // GETINT16/GETINT32 handle both string and typed-array
  }

  /** Read n bytes as a binary string (charCode === byte value). */
  readBytes(n) {
    let str = "";
    const end = Math.min(this.pos + n, this.data.length);
    while (this.pos < end) {
      str += String.fromCharCode(this.data[this.pos++]);
    }
    return str;
  }

  available() {
    return this.data.length - this.pos;
  }
}


// ───────────────────────────────────────────────────────────────────────────────
// Logging — replaces nsIConsoleService
// ───────────────────────────────────────────────────────────────────────────────

const LOOKOUT_DEBUG = false; // set true for verbose console output

function tnef_log_msg(msg, level) {
  if (LOOKOUT_DEBUG) console.log("[LookOut]", msg);
}


// ───────────────────────────────────────────────────────────────────────────────
// Preferences — returns hardcoded defaults (no nsIPrefBranch)
// ───────────────────────────────────────────────────────────────────────────────

const TNEF_DEFAULTS = {
  "body_part_prefix":               "body_part_",
  "attach_raw_mapi":                false,
  "disable_filename_character_set": false,
  "direct_to_calendar":             false,
};

function tnef_get_bool_pref(name, def)   { return name in TNEF_DEFAULTS ? TNEF_DEFAULTS[name] : (def !== undefined ? def : false); }
function tnef_get_string_pref(name, def) { return name in TNEF_DEFAULTS ? TNEF_DEFAULTS[name] : (def !== undefined ? def : ""); }
function tnef_get_int_pref(name, def)    { return name in TNEF_DEFAULTS ? TNEF_DEFAULTS[name] : (def !== undefined ? def : 0); }


// ───────────────────────────────────────────────────────────────────────────────
// TNEF constants
// ───────────────────────────────────────────────────────────────────────────────

const LVL_MESSAGE    = 0x1;
const LVL_ATTACHMENT = 0x2;

const TNEF_TRIPLES = 0x0000;
const TNEF_STRING  = 0x0001;
const TNEF_TEXT    = 0x0002;
const TNEF_DATE    = 0x0003;
const TNEF_SHORT   = 0x0004;
const TNEF_LONG    = 0x0005;
const TNEF_BYTE    = 0x0006;
const TNEF_WORD    = 0x0007;
const TNEF_DWORD   = 0x0008;

const TNEF_ATTR_OWNER                       = 0x0000;
const TNEF_ATTR_DATE_START                  = 0x0006;
const TNEF_ATTR_DATE_END                    = 0x0007;
const TNEF_ATTR_FROM                        = 0x8000;
const TNEF_ATTR_SUBJECT                     = 0x8004;
const TNEF_ATTR_DATE_SENT                   = 0x8005;
const TNEF_ATTR_BODY                        = 0x800c;
const TNEF_ATTR_ATTACH_DATA                 = 0x800f;
const TNEF_ATTR_ATTACH_TITLE                = 0x8010;
const TNEF_ATTR_ATTACH_METAFILE             = 0x8011;
const TNEF_ATTR_ATTACH_CREATE_DATE          = 0x8012;
const TNEF_ATTR_ATTACH_MODIFY_DATE          = 0x8013;
const TNEF_ATTR_DATE_MODIFY                 = 0x8020;
const TNEF_ATTR_ATTACH_TRANSPORT_FILENAME   = 0x9001;
const TNEF_ATTR_ATTACH_REND_DATA            = 0x9002;
const TNEF_ATTR_MAPI_PROPS                  = 0x9003;
const TNEF_ATTR_RECIPTABLE                  = 0x9004;
const TNEF_ATTR_ATTACHMENT                  = 0x9005;
const TNEF_ATTR_TNEF_VERSION                = 0x9006;
const TNEF_ATTR_OEM_CODEPAGE                = 0x9007;
const TNEF_ATTR_MESSAGE_CLASS               = 0x8008;
const TNEF_ATTR_MESSAGE_ID                  = 0x8009;
const TNEF_ATTR_PRIORITY                    = 0x800d;

const TNEF_SIGNATURE   = 0x223e9f78;
const MINIMUM_ATTR_LENGTH = 14;


// ───────────────────────────────────────────────────────────────────────────────
// Integer read helpers (little-endian)
// Works on both binary strings (via charCodeAt) and typed arrays.
// ───────────────────────────────────────────────────────────────────────────────

function GETINT64(p, i = 0) {
  let val = 0;
  if (typeof p === "string") {
    for (let j = 7; j >= 0; j--) val = val * 256 + p.charCodeAt(i + j);
  } else {
    for (let j = 7; j >= 0; j--) val = val * 256 + p[i + j];
  }
  return val;
}

function GETINT32(p, i = 0) {
  if (typeof p === "string")
    return ((p.charCodeAt(i+3)*256 + p.charCodeAt(i+2))*256 + p.charCodeAt(i+1))*256 + p.charCodeAt(i);
  return ((p[i+3]*256 + p[i+2])*256 + p[i+1])*256 + p[i];
}

function GETINT16(p, i = 0) {
  if (typeof p === "string") return p.charCodeAt(i) + p.charCodeAt(i+1)*256;
  return p[i] + p[i+1]*256;
}

function GETUTF16(p, i = 0, num_chars = 1) {
  let str = "";
  if (typeof p === "string") {
    while (num_chars--) { str += String.fromCharCode(p.charCodeAt(i) + p.charCodeAt(i+1)*256); i += 2; }
  } else {
    while (num_chars--) { str += String.fromCharCode(p[i] + p[i+1]*256); i += 2; }
  }
  return str;
}

function GETFLT32(p, i = 0) {
  const bin = typeof p === "string"
    ? [p.charCodeAt(i), p.charCodeAt(i+1), p.charCodeAt(i+2), p.charCodeAt(i+3)]
    : Array.from(p.slice(i, i+4));
  const exponent   = ((0xEF & bin[3]) << 1) | ((0x80 & bin[2]) >> 7);
  const signal     = 0x80 & bin[3];
  let significand  = 0, divisor = 0.5;
  let prec         = 23, bidx = 2;
  do {
    const start = prec % 8 || 8;
    let mask = 1 << start;
    while ((mask >>= 1)) { if (bin[bidx] & mask) significand += divisor; divisor *= 0.5; }
    prec -= start; bidx--;
  } while (prec);
  if (exponent === 255) return significand ? NaN : (signal ? -Infinity : Infinity);
  if (exponent && significand) return (1 + signal*-2) * Math.pow(2, exponent-127) * (1 + significand);
  if (!exponent && significand) return (1 + signal*-2) * Math.pow(2, -126) * significand;
  return 0;
}

function GETDBL64(p, i = 0) {
  const bin = typeof p === "string"
    ? Array.from({length:8}, (_, k) => p.charCodeAt(i+k))
    : Array.from(p.slice(i, i+8));
  const exponent   = ((0xEF & bin[7]) << 4) | ((0xF0 & bin[6]) >> 4);
  const signal     = 0x80 & bin[7];
  let significand  = 0, divisor = 0.5;
  let prec         = 52, bidx = 6;
  do {
    const start = prec % 8 || 8;
    let mask = 1 << start;
    while ((mask >>= 1)) { if (bin[bidx] & mask) significand += divisor; divisor *= 0.5; }
    prec -= start; bidx--;
  } while (prec);
  if (exponent === 2047) return significand ? NaN : (signal ? -Infinity : Infinity);
  if (exponent && significand) return (1 + signal*-2) * Math.pow(2, exponent-1023) * (1 + significand);
  if (!exponent && significand) return (1 + signal*-2) * Math.pow(2, -1022) * significand;
  return 0;
}


// ───────────────────────────────────────────────────────────────────────────────
// Charset conversion — replaces nsIScriptableUnicodeConverter
// ───────────────────────────────────────────────────────────────────────────────

function tnef_codepage_to_charset(cp) {
  const map = {
    874:"windows-874", 932:"shift-jis", 936:"gbk", 949:"euc-kr",
    950:"big5", 1250:"windows-1250", 1251:"windows-1251", 1252:"windows-1252",
    1253:"windows-1253", 1254:"windows-1254", 1255:"windows-1255",
    1256:"windows-1256", 1257:"windows-1257", 1258:"windows-1258"
  };
  return map[cp] || null;
}

function decode_string_from_charset(str, charset) {
  try {
    const bytes = Uint8Array.from(str, c => c.charCodeAt(0));
    return new TextDecoder(charset).decode(bytes);
  } catch (e) {
    return str;
  }
}


// ───────────────────────────────────────────────────────────────────────────────
// Utility
// ───────────────────────────────────────────────────────────────────────────────

function to_hex(x, len) {
  let hex = Math.floor(x).toString(16);
  if (len) while (hex.length < len*2) hex = "0" + hex;
  return hex;
}

function ntoa_pad(x, len, pad = "0") {
  let str = "" + x;
  while (str.length < len) str = pad + str;
  return str;
}

function pad_to_4byte(x) { return (x + 3) & ~3; }

function strtrim(str) {
  const m = (str ? "" + str : "").match(/\S+(\s+\S+)*/);
  return m && m.length > 0 ? m[0] : "";
}


// ───────────────────────────────────────────────────────────────────────────────
// File record
// ───────────────────────────────────────────────────────────────────────────────

function TnefFile(pkg) { this.pkg = pkg; }
TnefFile.prototype = { pkg: null, name: null, len: 0, data: null, date: null, mime_type: null, position: 0 };

function tnef_file_name_used(fname, files) {
  if (!files) return false;
  return files.some(f => f === fname);
}

function tnef_file_munge_fname(fname, files, code_page) {
  if (!fname || fname.length === 0) {
    let count = 0, file;
    do { file = "tnef-part-" + count++; } while (tnef_file_name_used(file, files));
    return file;
  }

  let converted = fname;
  if (!tnef_get_bool_pref("disable_filename_character_set")) {
    const charset = tnef_codepage_to_charset(code_page);
    if (charset) converted = decode_string_from_charset(fname, charset);
  }

  let file = converted, count = 0;
  while (tnef_file_name_used(file, files)) { file = converted + count++; }
  return file;
}

function tnef_file_notify(file, listener, is_final) {
  if (!listener) return;
  if (file.data || is_final) {
    if (file.position === 0 && listener.onTnefStart)
      listener.onTnefStart(file.name, file.mime_type, file.len, file.date);
    if (file.data) {
      if (listener.onTnefData) listener.onTnefData(file.position, file.data);
      file.position += file.data.length;
    }
    if (is_final && listener.onTnefEnd) listener.onTnefEnd();
  }
}

function tnef_file_add_mapi_attrs(file, files, pkg, attrs) {
  for (let i = 0; attrs[i]; i++) {
    if (!attrs[i].num_values) continue;
    switch (attrs[i].name) {
      case MAPI_ATTACH_LONG_FILENAME:
        file.name = tnef_file_munge_fname(attrs[i].values[0], files, pkg.code_page);
        break;
      case MAPI_ATTACH_DATA_OBJ:
        file.len  = attrs[i].values[0].length;
        file.data = attrs[i].values[0];
        break;
      case MAPI_ATTACH_MIME_TAG:
        file.mime_type = attrs[i].values[0];
        break;
    }
  }
}

function tnef_file_add_attr(file, files, attr, pkg, listener) {
  if (!file || !attr) return;
  switch (attr.name) {
    case TNEF_ATTR_ATTACH_MODIFY_DATE:
      file.dt = tnef_attr_parse_date(attr);
      break;
    case TNEF_ATTR_ATTACHMENT: {
      const mapi_attrs = mapi_attr_read(attr.buf, attr.len);
      if (mapi_attrs) {
        if (tnef_get_bool_pref("attach_raw_mapi"))
          tnef_pack_handle_mapi_attrs(pkg, mapi_attrs, listener);
        tnef_file_add_mapi_attrs(file, files, pkg, mapi_attrs);
      }
      break;
    }
    case TNEF_ATTR_ATTACH_TITLE:
      file.name = tnef_file_munge_fname(attr.buf, files, pkg.code_page);
      break;
    case TNEF_ATTR_ATTACH_DATA:
      file.len  = attr.len;
      file.data = attr.buf;
      break;
  }
}


// ───────────────────────────────────────────────────────────────────────────────
// TNEF date
// ───────────────────────────────────────────────────────────────────────────────

function tnef_date_parse(buf) {
  return new Date(GETINT16(buf,0), GETINT16(buf,2), GETINT16(buf,4),
                  GETINT16(buf,6), GETINT16(buf,8), GETINT16(buf,10));
}

function tnef_attr_parse_date(attr) { return tnef_date_parse(attr.buf); }


// ───────────────────────────────────────────────────────────────────────────────
// TNEF attribute reader
// ───────────────────────────────────────────────────────────────────────────────

let tnef_byte_pos = 0;

function TnefAttr() {}
TnefAttr.prototype = { lvl_type:0, type:0, name:0, len:0, buf:null };

function tnef_attr_check_checksum(attr, checksum) {
  let sum = 0;
  for (let i = 0; i < attr.len; i++) sum += attr.buf.charCodeAt(i);
  return (sum & 0xFFFF) === checksum;
}

function tnef_attr_incomplete(attr) {
  return attr.len >= 0 && (attr.buf == null || attr.buf.length !== attr.len);
}

function tnef_attr_read(instrm, prev_attr) {
  let attr;
  if (prev_attr) {
    attr = prev_attr;
  } else {
    attr = new TnefAttr();
    attr.lvl_type = instrm.read8();
    const name_type = instrm.readByteArray(4);
    attr.name = GETINT16(name_type, 0);
    attr.type = GETINT16(name_type, 2);
    attr.len  = GETINT32(instrm.readByteArray(4));
    tnef_byte_pos += 9;
  }

  const available = instrm.available();
  if (available > 0) {
    let togo = attr.buf ? (attr.len - attr.buf.length) : attr.len;
    if (!attr.buf) attr.buf = "";
    if (togo > available) togo = available;

    attr.buf += instrm.readBytes(togo);
    tnef_byte_pos += togo;

    if (attr.buf.length === attr.len) {
      const checksum = GETINT16(instrm.readByteArray(2));
      tnef_byte_pos += 2;
      if (!tnef_attr_check_checksum(attr, checksum))
        throw new Error("TNEF attribute checksum mismatch");
    }
  }
  return attr;
}


// ───────────────────────────────────────────────────────────────────────────────
// MAPI attribute reader
// ───────────────────────────────────────────────────────────────────────────────

const MULTI_VALUE_FLAG = 0x1000;
const GUID_EXISTS_FLAG = 0x8000;

function GUID() {}
GUID.prototype = { data1:0, data2:0, data3:0, data4: new Array(8) };

function MAPIAttr() {}
MAPIAttr.prototype = { type:0, name:0, num_values:0, values:null, guid:null, num_names:0, names:null };

function guid_parse_buf(buf, idx) {
  const guid = new GUID();
  guid.data1 = GETINT32(buf, idx);
  guid.data2 = GETINT16(buf, idx+4);
  guid.data3 = GETINT16(buf, idx+6);
  guid.data4 = [];
  for (let i = 0; i < 8; i++)
    guid.data4[i] = typeof buf === "string" ? buf.charCodeAt(idx+8+i) : buf[idx+8+i];
  return guid;
}

function mapi_attr_read(buf, len) {
  let idx = 0;
  const num_properties = GETINT32(buf, idx);
  idx += 4;
  const mattrs = new Array(num_properties + 1);

  for (let i = 0; i < num_properties; i++) {
    mattrs[i] = new MAPIAttr();
    mattrs[i].type = GETINT16(buf, idx); idx += 2;
    mattrs[i].name = GETINT16(buf, idx); idx += 2;

    if (mattrs[i].type & MULTI_VALUE_FLAG) mattrs[i].type -= MULTI_VALUE_FLAG;

    if (mattrs[i].name & GUID_EXISTS_FLAG) {
      mattrs[i].guid = guid_parse_buf(buf, idx); idx += 16;
      mattrs[i].num_names = GETINT32(buf, idx); idx += 4;
      if (mattrs[i].num_names > 0) {
        mattrs[i].names = [];
        for (let i2 = 0; i2 < mattrs[i].num_names; i2++) {
          const name_len = GETINT32(buf, idx); idx += 4;
          mattrs[i].names[i2] = typeof buf === "string" ? buf.substr(idx, name_len) : "";
          idx += pad_to_4byte(name_len);
        }
      } else {
        mattrs[i].name = GETINT32(buf, idx); idx += 4;
      }
    }

    switch (mattrs[i].type) {
      case MAPI_NULL:
        mattrs[i].num_values = 0; mattrs[i].values = null; break;
      case MAPI_SHORT: case MAPI_BOOLEAN:
        mattrs[i].num_values = 1; mattrs[i].values = [GETINT16(buf, idx)]; idx += 4; break;
      case MAPI_INT: case MAPI_ERROR:
        mattrs[i].num_values = 1; mattrs[i].values = [GETINT32(buf, idx)]; idx += 4; break;
      case MAPI_FLOAT:
        mattrs[i].num_values = 1; mattrs[i].values = [GETFLT32(buf, idx)]; idx += 4; break;
      case MAPI_DOUBLE: case MAPI_CURRENCY:
        mattrs[i].num_values = 1; mattrs[i].values = [GETDBL64(buf, idx)]; idx += 8; break;
      case MAPI_INT64:
        mattrs[i].num_values = 1; mattrs[i].values = [GETINT64(buf, idx)]; idx += 8; break;
      case MAPI_APPTIME: case MAPI_SYSTIME:
        mattrs[i].num_values = 1;
        mattrs[i].values = [new Date((GETINT64(buf, idx) - 0x019db1ded53e8000) * 0.0001)];
        idx += 8; break;
      case MAPI_CLSID:
        mattrs[i].num_values = 1; mattrs[i].values = [guid_parse_buf(buf, idx)]; idx += 16; break;
      case MAPI_STRING: case MAPI_UNICODE_STRING: case MAPI_OBJECT:
      case MAPI_BINARY: case MAPI_UNSPECIFIED: {
        mattrs[i].num_values = GETINT32(buf, idx); idx += 4;
        mattrs[i].values = new Array(mattrs[i].num_values);
        for (let v = 0; v < mattrs[i].num_values; v++) {
          const val_len = GETINT32(buf, idx); idx += 4;
          if (mattrs[i].type === MAPI_UNICODE_STRING) {
            mattrs[i].values[v] = GETUTF16(buf, idx, (val_len - 1) >> 1);
          } else if (mattrs[i].type === MAPI_STRING) {
            mattrs[i].values[v] = typeof buf === "string" ? buf.substr(idx, val_len - 1) : "";
          } else {
            mattrs[i].values[v] = typeof buf === "string" ? buf.substr(idx, val_len) : "";
          }
          idx += pad_to_4byte(val_len);
        }
        break;
      }
    }
  }
  mattrs[num_properties] = null;
  return mattrs;
}

function mapi_attr_find(mattrs, name_id) {
  if (!mattrs) return null;
  for (let i = 0; mattrs[i] && mattrs[i].name !== name_id; i++);
  return mattrs.find ? mattrs.find(a => a && a.name === name_id) || null : null;
}


// ───────────────────────────────────────────────────────────────────────────────
// RTF decompression
// ───────────────────────────────────────────────────────────────────────────────

const rtf_uncompressed_magic = 0x414c454d;
const rtf_compressed_magic   = 0x75465a4c;
const rtf_prebuf = "{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx";

function is_rtf_data(data) {
  const magic = GETINT32(data, 8);
  return magic === rtf_uncompressed_magic || magic === rtf_compressed_magic;
}

function decompress_rtf_data(src, len) {
  const prebuf_len = rtf_prebuf.length;
  let numin = 0, numout = prebuf_len, flag_count = 0, flags = 0;
  let dest = rtf_prebuf;

  while (numout < len + prebuf_len) {
    flags = ((flag_count++ % 8) === 0) ? src.charCodeAt(numin++) : (flags >> 1);
    if (flags & 1) {
      let offset = src.charCodeAt(numin), length = src.charCodeAt(numin+1);
      numin += 2;
      offset = (offset << 4) | (length >> 4);
      length = (length & 0xF) + 2;
      offset = (numout & 0xfffff000) + offset;
      if (offset >= numout) offset -= 4096;
      const end = offset + length;
      while (offset < end) { dest += dest.charAt(offset); offset++; }
    } else {
      dest += numin < src.length ? src.charAt(numin++) : " ";
    }
    numout = dest.length;
  }
  return dest.slice(prebuf_len);
}

function rtf_data_parse(data, len) {
  let idx = 0;
  const compr_size  = GETINT32(data, idx); idx += 4;
  const uncompr_size = GETINT32(data, idx); idx += 4;
  const magic       = GETINT32(data, idx); idx += 4;
  idx += 4; // checksum

  if (magic === rtf_uncompressed_magic)
    return typeof data === "string" ? data.slice(idx, idx + uncompr_size - 1) : null;
  if (magic === rtf_compressed_magic)
    return decompress_rtf_data(typeof data === "string" ? data.slice(idx) : "", uncompr_size);
  return null;
}

function rtf_to_escaped_text(rtf_data) {
  let index = rtf_data.indexOf("\\pard\\plain");
  if (index < 0) index = 0;
  let text = "", in_escape = false, block_depth = 0;
  for (; index < rtf_data.length; index++) {
    const c = rtf_data.charAt(index);
    if      (c === "}") { block_depth--; in_escape = false; }
    else if (c === "{") { block_depth++; }
    else {
      if (c === "\\") in_escape = true;
      else if (in_escape && " \t\n\r".includes(c)) in_escape = false;
      if (block_depth === 1 && !in_escape) {
        if      (c === "\n") text += "\\n";
        else if (c === "\r") { /* skip */ }
        else if (c === ";")  text += "\\;";
        else if (c === ",")  text += "\\,";
        else text += c;
      }
    }
  }
  return text + "\n";
}


// ───────────────────────────────────────────────────────────────────────────────
// Address helpers (simplified, no nsIMsgHeaderParser)
// ───────────────────────────────────────────────────────────────────────────────

function decompose_rfc822_address(address) {
  let parts = address.match(/^\s*((?:[^\x28\x29\x3c\x3e\x40\x3a\x3b\x5b\x5c\x5d]+|"[^"]*")*)[<(]([A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,6})[)>]\s*$/i);
  if (!parts) parts = address.match(/^\s*()([A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,6})$/i);
  if (parts) { parts.shift(); parts[0] = strtrim(parts[0]); return parts; }
  return [address, ""];
}

function tnef_pack_get_name_addr(pkg, orig_name_addr) {
  return decompose_rfc822_address(orig_name_addr);
}


// ───────────────────────────────────────────────────────────────────────────────
// Body/body-part handlers
// ───────────────────────────────────────────────────────────────────────────────

function tnef_pack_handle_body_part(pkg, data, len, content_type, listener) {
  if (!data) return;
  const prefix = tnef_get_string_pref("body_part_prefix", "body_part_");
  const file = new TnefFile(pkg);
  file.data = typeof data === "string" ? data : String.fromCharCode(...data);
  file.name = prefix + pkg.num_body_parts;
  const ext_map = {"text/plain":".txt","text/html":".html","application/rtf":".rtf","text/calendar":".ics","text/x-vcard":".vcf"};
  if (ext_map[content_type]) file.name += ext_map[content_type];
  file.len = len;
  let mimeType = content_type;
  if ((content_type === "text/plain" || content_type === "text/html") && pkg.code_page) {
    const charset = tnef_codepage_to_charset(pkg.code_page);
    if (charset) mimeType = `${content_type}; charset=${charset}`;
  }
  file.mime_type = mimeType;
  tnef_file_notify(file, listener, true);
  pkg.num_body_parts++;
}

function tnef_pack_handle_text_attr(pkg, attr, listener) {
  tnef_pack_handle_body_part(pkg, attr.buf, attr.len, "text/plain", listener);
}

function tnef_pack_handle_html_data(pkg, mattr, listener) {
  for (let j = 0; j < mattr.num_values; j++)
    tnef_pack_handle_body_part(pkg, mattr.values[j], mattr.values[j].length, "text/html", listener);
}

function tnef_pack_handle_rtf_data(pkg, mattr, listener) {
  for (let j = 0; j < mattr.num_values; j++) {
    if (is_rtf_data(mattr.values[j])) {
      const rtf = rtf_data_parse(mattr.values[j], mattr.values[j].length);
      if (rtf) tnef_pack_handle_body_part(pkg, rtf, rtf.length, "application/rtf", listener);
    }
  }
}

function mescape(str) {
  return str.replace(/\n/g,"\\n").replace(/\t/g,"\\t").replace(/,/g,"\\,").replace(/"/g,'\\"');
}

function tnef_pack_handle_mapi_attrs(pkg, mattrs, listener) {
  let data = "";
  for (let i = 0; i < mattrs.length && mattrs[i]; i++) {
    data += (mattrs[i].name || "?") + ": type=" + mattrs[i].type + ";";
    if (mattrs[i].values) {
      data += " value='" + (mattrs[i].values[0] || "") + "'";
    }
    data += "\n";
  }
  tnef_pack_handle_body_part(pkg, data, data.length, "text/plain", listener);
}


// ───────────────────────────────────────────────────────────────────────────────
// Calendar / VCard
// ───────────────────────────────────────────────────────────────────────────────

function date_from_1601_mins(mins_1601) {
  return new Date((mins_1601 - 11644473600/60) * 60e6);
}

function ical_date_string(dt) {
  return "" + dt.getUTCFullYear() + ntoa_pad(dt.getUTCMonth()+1,2) +
    ntoa_pad(dt.getUTCDate(),2) + "T" + ntoa_pad(dt.getUTCHours(),2) +
    ntoa_pad(dt.getUTCMinutes(),2) + ntoa_pad(dt.getUTCSeconds(),2) + "Z";
}

function ical_day_list_from_bitset(bits) {
  const days = ["SU","MO","TU","WE","TH","FR","SA"];
  return days.filter((_, i) => bits & (1 << i)).join(",");
}

function tnef_pack_appt_attendees_ics(pkg, liststr, role) {
  if (!liststr) return "";
  return liststr.split(";").map(a => {
    const parts = tnef_pack_get_name_addr(pkg, a);
    let s = "ATTENDEE;PARTSTAT=NEEDS-ACTION;ROLE=" + role + ";RSVP=TRUE";
    if (parts.length > 1 && parts[1])
      s += `;CN="${parts[0]}":mailto:"${parts[1]}"\n`;
    else
      s += ":" + parts[0] + "\n";
    return s;
  }).join("");
}

function tnef_pack_handle_contact_data(pkg, mattrs, listener) {
  let vcal_str = "BEGIN:VCARD\nPRODID:-//Mozilla//Mozilla Mail//EN\nVERSION:2.1\n";
  const find = name => mapi_attr_find(mattrs, name);
  const phone_map = [
    [MAPI_CONTACT_BUSINESS_PHONE, "work,voice"], [MAPI_CONTACT_HOME_PHONE, "home,voice"],
    [MAPI_CONTACT_PRIMARY_PHONE, "pref,voice"], [MAPI_CONTACT_MOBILE_PHONE, "cell,voice"],
    [MAPI_CONTACT_BUSINESS_FAX, "work,fax"]
  ];
  const fn_a = find(MAPI_SENDER_SEARCH_KEY) || find(MAPI_APPOINTMENT_ORGANIZER_ALIAS);
  if (fn_a && fn_a.num_values > 0) vcal_str += "FN:" + mescape(fn_a.values[0]) + "\n";
  const org = find(MAPI_COMPANY_NAME);
  if (org && org.num_values > 0) vcal_str += "ORG:" + org.values[0] + "\n";
  for (const [mapiName, type] of phone_map) {
    const m = find(mapiName);
    if (m && m.num_values > 0) vcal_str += `TEL;TYPE=${type}:${m.values[0]}\n`;
  }
  vcal_str += "END:VCARD\n";
  tnef_pack_handle_body_part(pkg, vcal_str, vcal_str.length, "text/x-vcard", listener);
}

function tnef_pack_handle_appt_data(pkg, mattrs, listener) {
  const find = name => mapi_attr_find(mattrs, name);
  const is_cancel = pkg.msg_class && (pkg.msg_class.includes(".MtgCncl") || pkg.msg_class.includes(".Meeting.Canceled"));
  let vcal_str = "BEGIN:VCALENDAR\n";
  vcal_str += is_cancel ? "METHOD:CANCEL\n" : "METHOD:REQUEST\n";
  vcal_str += "PRODID:-//Mozilla//Mozilla Mail//EN\nVERSION:2.0\nBEGIN:VEVENT\n";

  const uid_a = find(MAPI_MEETING_CLEAN_GLOBAL_OBJECT_ID) || find(MAPI_MEETING_GLOBAL_OBJECT_ID) || find(MAPI_MAPPING_SIGNATURE);
  if (uid_a && uid_a.num_values > 0) {
    vcal_str += "UID:";
    for (let i = 0; i < uid_a.values[0].length; i++)
      vcal_str += to_hex(uid_a.values[0].charCodeAt(i), 1);
    vcal_str += "\n";
  }

  const seq = find(MAPI_APPOINTMENT_SEQUENCE);
  if (seq && seq.num_values > 0) vcal_str += "SEQUENCE:" + seq.values[0] + "\n";

  const subj = find(MAPI_CONVERSATION_TOPIC);
  if (subj) vcal_str += "SUMMARY:" + subj.values[0] + "\n";

  const rtf_a = find(MAPI_RTF_COMPRESSED);
  if (rtf_a) {
    const rtf_data = rtf_data_parse(rtf_a.values[0], rtf_a.values[0].length);
    if (rtf_data) vcal_str += "DESCRIPTION:" + rtf_to_escaped_text(rtf_data);
  }

  const loc = find(MAPI_APPOINTMENT_LOCATION);
  if (loc) vcal_str += "LOCATION:" + mescape(loc.values[0]) + "\n";

  for (const [key, prop] of [[MAPI_START_DATE||MAPI_APPOINTMENT_START_WHOLE,"DTSTART"],[MAPI_END_DATE||MAPI_APPOINTMENT_END_WHOLE,"DTEND"],[MAPI_CREATION_TIME,"CREATED"]]) {
    const m = find(key);
    if (m && m.num_values) vcal_str += prop + ":" + ical_date_string(m.values[0]) + "\n";
  }

  vcal_str += "END:VEVENT\nEND:VCALENDAR\n";
  tnef_pack_handle_body_part(pkg, vcal_str, vcal_str.length, "text/calendar", listener);
}


// ───────────────────────────────────────────────────────────────────────────────
// Package parser
// ───────────────────────────────────────────────────────────────────────────────

function TnefPackage() {}
TnefPackage.prototype = {
  files:[], msg_class:null, cur_file:null, cur_attr:null,
  num_body_parts:0, msg_header:null, code_page:0
};

function tnef_pack_read_object(pkg, instrm) {
  if (pkg.cur_attr) {
    const togo = pkg.cur_attr.len - pkg.cur_attr.buf.length;
    if (instrm.available() < togo) return null; // not enough data
  } else {
    if (instrm.available() < MINIMUM_ATTR_LENGTH) return null;
  }
  return tnef_attr_read(instrm, pkg.cur_attr);
}

function tnef_pack_data_left(instrm) {
  const dl = instrm.available();
  return dl === 0 || dl >= MINIMUM_ATTR_LENGTH;
}

/**
 * Entry point. Parses a complete TNEF stream and calls listener callbacks.
 * @param {ByteStream} instrm
 * @param {object|null} msg_header
 * @param {object} listener  { onTnefStart, onTnefData, onTnefEnd }
 * @param {TnefPackage|null} prev_pack
 * @returns {TnefPackage|null}
 */
function tnef_pack_parse_stream(instrm, msg_header, listener, prev_pack) {
  let pkg;
  if (prev_pack) {
    pkg = prev_pack;
  } else {
    pkg = new TnefPackage();
    pkg.files = [];
    pkg.msg_header = msg_header;

    const sig = GETINT32(instrm.readByteArray(4));
    if (sig !== TNEF_SIGNATURE) {
      tnef_log_msg("LookOut: Not a TNEF file (sig=" + sig.toString(16) + ")", 5);
      return null;
    }
    const key = GETINT16(instrm.readByteArray(2));
    tnef_log_msg("TNEF Key: " + to_hex(key, 2), 8);
    tnef_byte_pos = 6;
  }

  pkg.cur_attr = tnef_pack_read_object(pkg, instrm);
  if (pkg.cur_attr && tnef_attr_incomplete(pkg.cur_attr)) return pkg;

  while (pkg.cur_attr) {
    if (pkg.cur_attr.name === TNEF_ATTR_OEM_CODEPAGE) {
      pkg.code_page = GETINT32(pkg.cur_attr.buf);
    }
    if (pkg.cur_attr.name === TNEF_ATTR_ATTACH_REND_DATA) {
      if (pkg.cur_file) tnef_file_notify(pkg.cur_file, listener, true);
      pkg.cur_file = new TnefFile(pkg);
    }

    switch (pkg.cur_attr.lvl_type) {
      case LVL_MESSAGE:
        if (pkg.cur_attr.name === TNEF_ATTR_BODY) {
          tnef_pack_handle_text_attr(pkg, pkg.cur_attr, listener);
        } else if (pkg.cur_attr.name === TNEF_ATTR_MESSAGE_CLASS) {
          pkg.msg_class = pkg.cur_attr.buf;
        } else if (pkg.cur_attr.name === TNEF_ATTR_MAPI_PROPS) {
          const mapi_attrs = mapi_attr_read(pkg.cur_attr.buf, pkg.cur_attr.len);
          if (mapi_attrs) {
            let has_contact = false;
            if (tnef_get_bool_pref("attach_raw_mapi"))
              tnef_pack_handle_mapi_attrs(pkg, mapi_attrs, listener);
            for (let i = 0; mapi_attrs[i]; i++) {
              if (mapi_attrs[i].name === MAPI_BODY_HTML)
                tnef_pack_handle_html_data(pkg, mapi_attrs[i], listener);
              else if (mapi_attrs[i].name === MAPI_RTF_COMPRESSED)
                tnef_pack_handle_rtf_data(pkg, mapi_attrs[i], listener);
              if (mapi_attrs[i].name > 0x3A00 && mapi_attrs[i].name <= 0x3AFF)
                has_contact = true;
            }
            if (pkg.msg_class && (
                pkg.msg_class.startsWith("IPM.Appointment") ||
                pkg.msg_class.startsWith("IPM.Schedule") ||
                pkg.msg_class.startsWith("IPM.Microsoft Schedule")))
              tnef_pack_handle_appt_data(pkg, mapi_attrs, listener);
            if (has_contact)
              tnef_pack_handle_contact_data(pkg, mapi_attrs, listener);
          }
        }
        break;

      case LVL_ATTACHMENT:
        if (!pkg.cur_file) pkg.cur_file = new TnefFile(pkg);
        tnef_file_add_attr(pkg.cur_file, pkg.files, pkg.cur_attr, pkg, listener);
        if (pkg.cur_file.name && pkg.cur_file.len > 0)
          pkg.files.push(pkg.cur_file.name);
        break;
    }

    pkg.cur_attr = null;
    pkg.cur_attr = tnef_pack_read_object(pkg, instrm);
    if (pkg.cur_attr && tnef_attr_incomplete(pkg.cur_attr)) return pkg;
  }

  if (pkg.cur_file) { tnef_file_notify(pkg.cur_file, listener, true); pkg.cur_file = null; }
  if (pkg.cur_attr) pkg.cur_attr = null;
  return null;
}


// ───────────────────────────────────────────────────────────────────────────────
// Public API — called from background.js
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Decode a TNEF (winmail.dat) file from a Uint8Array.
 * @param {Uint8Array} uint8Array
 * @returns {{name:string, contentType:string, dataBase64:string, size:number}[]}
 */
function milyValidateTnefEnvelope(bytes) {
  if (!bytes || typeof bytes.length !== "number" ||
      bytes.length < 6 || bytes.length > 256 * 1024 * 1024)
    return false;
  if (bytes[0] !== 0x78 || bytes[1] !== 0x9f ||
      bytes[2] !== 0x3e || bytes[3] !== 0x22)
    return false;
  let offset = 6, count = 0;
  while (offset < bytes.length) {
    const remaining = bytes.length - offset;
    if (remaining < 11) {
      if (remaining > 2) return false;
      for (let i = offset; i < bytes.length; i++) if (bytes[i] !== 0) return false;
      return true; // Some legacy clients pad the final TNEF with up to two NUL bytes.
    }
    if (++count > 100000) return false;
    const n = (bytes[offset + 5] | (bytes[offset + 6] << 8) |
      (bytes[offset + 7] << 16) | (bytes[offset + 8] << 24)) >>> 0;
    if (n > bytes.length - offset - 11) return false;
    // Validate every attribute, including zero-byte attributes skipped by legacy readers.
    const dataStart = offset + 9;
    const checksumAt = dataStart + n;
    let checksum = 0;
    for (let i = dataStart; i < checksumAt; i++) checksum = (checksum + bytes[i]) & 0xffff;
    if (checksum !== (bytes[checksumAt] | (bytes[checksumAt + 1] << 8))) return false;
    offset += n + 11;
  }
  return offset === bytes.length;
}
function decodeTNEF(uint8Array) {
  if (!milyValidateTnefEnvelope(uint8Array)) return [];
  const files = [];
  let currentFile = null;
  let currentChunks = [];

  const listener = {
    onTnefStart(name, contentType, length, date) {
      currentFile = {
        name:        String(name || "unknown.dat").replace(/\0+$/g, "").replace(/[\\/]/g, "_"),
        contentType: contentType || "application/octet-stream",
        date:        date        || null
      };
      currentChunks = [];
    },
    onTnefData(position, data) {
      if (data) currentChunks.push(data);
    },
    onTnefEnd() {
      if (currentFile) {
        const currentData = currentChunks.join("");
        try {
          currentFile.dataBase64 = btoa(currentData);
        } catch (_) {
          // Fallback for edge-case encoding issues
          const bytes = new Uint8Array(currentData.length);
          for (let i = 0; i < currentData.length; i++)
            bytes[i] = currentData.charCodeAt(i) & 0xFF;
          currentFile.dataBase64 = btoa(String.fromCharCode(...bytes));
        }
        currentFile.size = currentData.length;
        files.push(currentFile);
        currentFile = null;
        currentChunks = [];
      }
    }
  };

  try {
    const stream = new ByteStream(uint8Array);
    tnef_pack_parse_stream(stream, null, listener, null);
  } catch (err) {
    console.error("[LookOut] Error decoding TNEF:", err);
    return []; // Reject any partial results after an error.
  }

  return files;
}

/**
 * Recover only complete attachment groups before the first invalid attribute.
 * Never try to resynchronize on arbitrary bytes or recover the damaged group.
 * This function is exclusively for manual retrieval; complete MIME rewriting
 * must continue to use strict decodeTNEF.
 */
function recoverCompleteTNEFPrefix(bytes) {
  if (!bytes || bytes.length < 6 || bytes.length > 256 * 1024 * 1024 ||
      bytes[0] !== 0x78 || bytes[1] !== 0x9f || bytes[2] !== 0x3e || bytes[3] !== 0x22) return [];
  let offset = 6, safeEnd = 0, seenAttachment = false, count = 0;
  while (offset < bytes.length) {
    if (bytes.length - offset < 11 || ++count > 100000) break;
    const n = (bytes[offset + 5] | bytes[offset + 6] << 8 |
      bytes[offset + 7] << 16 | bytes[offset + 8] << 24) >>> 0;
    if (n > bytes.length - offset - 11) break;
    const dataStart = offset + 9;
    const checksumAt = dataStart + n;
    let sum = 0;
    for (let i = dataStart; i < checksumAt; i++) sum = (sum + bytes[i]) & 0xffff;
    if (sum !== (bytes[checksumAt] | bytes[checksumAt + 1] << 8)) break;
    // attAttachRenddata (level 2) begins a new attachment group.
    const attribute = bytes[offset + 1] | bytes[offset + 2] << 8;
    if (bytes[offset] === 2 && attribute === 0x9002) {
      if (seenAttachment) safeEnd = offset;
      seenAttachment = true;
    }
    offset = checksumAt + 2;
  }
  // No recovery for a complete input, an unknown prefix, or a single bad attachment.
  if (offset === bytes.length || !safeEnd || milyValidateTnefEnvelope(bytes)) return [];
  return decodeTNEF(bytes.subarray(0, safeEnd));
}
