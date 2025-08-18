// src/services/mirror.js
export const HandleType = {
  LRMirror: 'lr',
  UDMirror: 'ud',
  HalfRotation: 'half',
  Rotation45: 'rot45',
  CcwRotation45: 'ccw45'
};

const MIRROR_LEFT_RIGHT_MAP = { '1':'8','2':'7','3':'6','4':'5','5':'4','6':'3','7':'2','8':'1','q':'p','p':'q','<':'>','>':'<','z':'s','s':'z' };
const MIRROR_LEFT_RIGHT_SPECIAL_MAP = { '8':'2','2':'8','3':'7','7':'3','4':'6','6':'4','1':'1','5':'5' };
const MIRROR_SPECIAL_PREFIX = new Set(['D','E','d','e']);

const MIRROR_UPSIDE_DOWN_MAP = { '4':'1','5':'8','6':'7','3':'2','7':'6','2':'3','8':'5','1':'4','q':'p','p':'q','z':'s','s':'z' };
const MIRROR_UPSIDE_DOWN_SPECIAL_MAP = { '4':'2','2':'4','1':'5','5':'1','8':'6','6':'8','3':'3','7':'7' };

const ROTATE_CW_45_MAP = { '8':'1','7':'8','6':'7','5':'6','4':'5','3':'4','2':'3','1':'2' };
const ROTATE_CCW_45_MAP = { '1':'8','2':'1','3':'2','4':'3','5':'4','6':'5','7':'6','8':'7' };
const ROTATE_45_SPECIAL_MAP = {'<':'>','>':'<'};
const ROTATE_CW_45_SPECIAL_PREFIX = new Set(['2','6']);
const ROTATE_CCW_45_SPECIAL_PREFIX = new Set(['3','7']);

const HS_SEQUENCE = '<HS*';

export function noteMirrorHandle(input, typeString) {
  if (!input || typeof input !== 'string') return input || '';

  let result = '';
  let curPart = '';
  let isPartIgnored = false;
  let hsStatus = 0;

  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    curPart += c;

    if (!isPartIgnored && (c === '{' || c === '}' || c === '(' || c === ')')) {
      isPartIgnored = true;
    }

    if (hsStatus === 0) {
      if (c === HS_SEQUENCE[0]) hsStatus = 1;
    } else if (hsStatus > 0 && hsStatus < HS_SEQUENCE.length) {
      if (!/\s/.test(c)) {
        if (c === HS_SEQUENCE[hsStatus]) {
          hsStatus++;
          if (hsStatus === HS_SEQUENCE.length) isPartIgnored = true;
        } else {
          hsStatus = 0;
        }
      }
    }

    if (c === '}' || c === ')' || c === ',' || c === '/' || c === '`' ||
        (hsStatus === HS_SEQUENCE.length && c === '>')) {
      result += isPartIgnored ? curPart : noteMirrorPart(curPart, typeString);
      curPart = '';
      isPartIgnored = false;
      hsStatus = 0;
    }
  }

  if (curPart.length > 0) {
    result += isPartIgnored ? curPart : noteMirrorPart(curPart, typeString);
  }

  return result;
}

function noteMirrorPart(str, typeString) {
  switch (typeString) {
    case HandleType.LRMirror:
      return normalMirrorPart(str, MIRROR_LEFT_RIGHT_MAP, MIRROR_LEFT_RIGHT_SPECIAL_MAP, MIRROR_SPECIAL_PREFIX);
    case HandleType.UDMirror:
      return normalMirrorPart(str, MIRROR_UPSIDE_DOWN_MAP, MIRROR_UPSIDE_DOWN_SPECIAL_MAP, MIRROR_SPECIAL_PREFIX);
    case HandleType.HalfRotation:
      return normalMirrorPart(
        normalMirrorPart(str, MIRROR_LEFT_RIGHT_MAP, MIRROR_LEFT_RIGHT_SPECIAL_MAP, MIRROR_SPECIAL_PREFIX),
        MIRROR_UPSIDE_DOWN_MAP, MIRROR_UPSIDE_DOWN_SPECIAL_MAP, MIRROR_SPECIAL_PREFIX
      );
    case HandleType.Rotation45:
      return normalMirrorPart(str, ROTATE_CW_45_MAP, ROTATE_45_SPECIAL_MAP, ROTATE_CW_45_SPECIAL_PREFIX);
    case HandleType.CcwRotation45:
      return normalMirrorPart(str, ROTATE_CCW_45_MAP, ROTATE_45_SPECIAL_MAP, ROTATE_CCW_45_SPECIAL_PREFIX);
    default:
      return str;
  }
}

function normalMirrorPart(str, normalMap, specialMap, specialPrefixSet) {
  let out = '';
  let isSpecialPrefix = false;
  let isInBracket = false;

  for (let i = 0; i < str.length; i++) {
    const c = str[i];

    if (/\s/.test(c)) { out += c; continue; }

    if (isInBracket || c === '[') {
      out += c;
    } else if (isSpecialPrefix) {
      isSpecialPrefix = false;
      if (specialMap[c] !== undefined) out += specialMap[c];
      else if (normalMap[c] !== undefined) out += normalMap[c];
      else out += c;
    } else {
      out += (normalMap[c] !== undefined) ? normalMap[c] : c;
    }

    if (c === '[') isInBracket = true;
    else if (c === ']') isInBracket = false;

    if (specialPrefixSet.has(c)) isSpecialPrefix = true;
  }

  return out;
}
