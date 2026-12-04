import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitiseRecognitionJpeg } from '../../supabase/functions/_shared/guestRecognitionJpeg';

const segment = (marker: number, body: number[]) => [255, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
const frame = (mode = 0xc0, width = 80, height = 60) => segment(mode, [8,height >> 8,height & 255,width >> 8,width & 255,1,1,0x11,0]);
const tables = [...segment(0xdb,[0,...Array(64).fill(1)]), ...segment(0xc4,[0,1,...Array(15).fill(0),0])];
const scan = (progressive = false) => segment(0xda,[1,1,0,0,progressive ? 0 : 63,0]);
const jpeg = (...inside: number[][]) => new Uint8Array([255,216,...inside.flat(),255,217]);
const good = () => jpeg(frame(),tables,scan(),[1,2,255,0,3,255,208,4]);

test('accepts bounded JPEG and preserves stuffed entropy and restart markers', () => {
  const source = good(); const clean = sanitiseRecognitionJpeg(source);
  assert.deepEqual(clean.bytes,source); assert.equal(clean.width,80); assert.equal(clean.height,60);
});
test('removes every APP and comment segment, including between progressive scans', () => {
  const metadata = [...Array.from({length:16},(_,n)=>segment(0xe0+n,[69,88,73,70,71,80,83])).flat(),...segment(0xfe,[80,82,73,86,65,84,69])];
  const source=jpeg(metadata,frame(0xc2),tables,scan(true),[2,255,0,3],metadata,scan(true),[4]);
  assert.deepEqual(sanitiseRecognitionJpeg(source).bytes,jpeg(frame(0xc2),tables,scan(true),[2,255,0,3],scan(true),[4]));
  assert.equal(sanitiseRecognitionJpeg(source).bytes.includes(71),false);
});
test('rejects truncated headers, scans, entropy markers and missing end marker', () => {
  const source=good();
  for(let n=0;n<source.length;n++) assert.throws(()=>sanitiseRecognitionJpeg(source.slice(0,n)),/Choose a JPEG/);
  assert.throws(()=>sanitiseRecognitionJpeg(jpeg(frame(),tables,[255,218,0,1])),/Choose a JPEG/);
  assert.throws(()=>sanitiseRecognitionJpeg(jpeg(frame(),tables,scan(),[255])),/Choose a JPEG/);
});
test('rejects invalid lengths, duplicate frames, unsupported frames, trailing payload and no entropy', () => {
  for (const source of [
    jpeg([255,225,0,0],frame(),tables,scan(),[1]),
    jpeg(frame(),frame(),tables,scan(),[1]),
    jpeg(frame(0xc1),tables,scan(),[1]),
    new Uint8Array([...good(),69,88,73,70]),
    jpeg(frame(),tables,scan()),
    jpeg(frame(),scan(),[1]),
    jpeg(frame(),tables,segment(0xda,[1,2,0,0,63,0]),[1]),
    jpeg(frame(),tables,segment(0xdd,[0]),scan(),[1]),
  ]) assert.throws(()=>sanitiseRecognitionJpeg(source),/Choose a JPEG/);
});
test('rejects oversized files and dimensions and incorrect quantisation or Huffman lengths', () => {
  for (const source of [
    new Uint8Array(2*1024*1024+1),
    jpeg(frame(0xc0,2049),tables,scan(),[1]),
    jpeg(frame(0xc0,0),tables,scan(),[1]),
    jpeg(frame(),segment(0xdb,[0,1]),tables,scan(),[1]),
    jpeg(frame(),segment(0xc4,[0,255,...Array(15).fill(0),0]),tables,scan(),[1]),
  ]) assert.throws(()=>sanitiseRecognitionJpeg(source),/Choose a JPEG/);
});
