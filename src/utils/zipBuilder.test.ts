import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZipArchive } from './zipBuilder';

test('produces PKZIP container matching entry count and signatures', () => {
  const sampleFiles = [
    { path: 'README.md', content: 'VoiceAssist Android Project' },
    { path: 'app/src/main/AndroidManifest.xml', content: '<manifest package="com.voiceassist"/>' },
  ];

  const archive = buildZipArchive(sampleFiles);
  const reader = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);

  // Verify local header magic bytes (0x04034b50)
  assert.equal(reader.getUint32(0, true), 0x04034b50);

  // Verify End of Central Directory record at the end of buffer
  const tailIndex = archive.byteLength - 22;
  assert.equal(reader.getUint32(tailIndex, true), 0x06054b50);
  assert.equal(reader.getUint16(tailIndex + 8, true), sampleFiles.length);
  assert.equal(reader.getUint16(tailIndex + 10, true), sampleFiles.length);
});
