import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import mongoose from 'mongoose';
import multer from 'multer';
import express from 'express';
import axios from 'axios';
import pg from 'pg';
import { createClient } from 'redis';
import { compressImage } from '../middleware/compressImage.js';

const providerKeys = ['MONGODB_URI', 'MONGO_URI', 'DATABASE_URL', 'PGHOST', 'REDIS_URL',
  'SPACES_KEY', 'SPACES_SECRET', 'SPACES_BUCKET', 'SPACES_ENDPOINT', 'JWT_SECRET',
  'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN'];
const packages = ['sharp', '@aws-sdk/client-s3', '@aws-sdk/s3-request-presigner',
  '@modelcontextprotocol/sdk', 'zod', 'xlsx', 'mongoose', 'multer', 'express', 'axios', 'pg', 'redis'];

export function validateContainerRuntime(runtime) {
  assert.equal(runtime.node, 'v22.23.5', 'The actual Docker Node version must match its reviewed base');
  assert.equal(runtime.platform, 'linux');
  assert.equal(runtime.arch, 'x64');
  assert.match(runtime.alpine, /^3\.24\.\d+$/);
  assert.equal(runtime.muslLoader, true, 'The image must load the Alpine musl native dependency');
  assert.equal(runtime.glibc, null, 'A glibc host result cannot stand in for the Alpine image');
  assert.equal(runtime.uid, 1000, 'Run the probe as the unprivileged image node user');
  assert.deepEqual(runtime.networkInterfaces, ['lo'], 'Only the network-none loopback interface may exist');
  assert.deepEqual(runtime.providerEnvironmentPresent, [], 'Provider credentials or service endpoints are not allowed');
}

export async function inspectContainerRuntime() {
  return {
    node: process.version, platform: process.platform, arch: process.arch,
    alpine: (await fs.readFile('/etc/alpine-release', 'utf8')).trim(),
    muslLoader: (await fs.readdir('/lib')).includes('ld-musl-x86_64.so.1'),
    glibc: process.report.getReport().header.glibcVersionRuntime ?? null,
    uid: process.getuid(), networkInterfaces: Object.keys(os.networkInterfaces()).sort(),
    providerEnvironmentPresent: providerKeys.filter(key => Boolean(process.env[key])),
  };
}

export async function verifyDependencyImports() {
  for (const value of [S3Client, PutObjectCommand, getSignedUrl, McpServer, mongoose.connect,
    multer, express, axios.request, pg.Client, createClient]) assert.equal(typeof value, 'function');
  const schema = z.object({ id: z.string().trim().min(1) }).strict();
  assert.deepEqual(schema.parse({ id: ' synthetic ' }), { id: 'synthetic' });
  assert.equal(schema.safeParse({ id: 'synthetic', unrecognized: true }).success, false);
  assert.equal(XLSX.version, '0.20.3');
  const lock = JSON.parse(await fs.readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const versions = {};
  for (const name of packages) {
    const manifest = JSON.parse(await fs.readFile(new URL('../node_modules/' + name + '/package.json', import.meta.url), 'utf8'));
    assert.equal(manifest.version, lock.packages['node_modules/' + name].version, name + ' must match the exact image lock');
    versions[name] = manifest.version;
  }
  assert.equal(versions.sharp, '0.35.6');
  return versions;
}

export async function verifySyntheticImages() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'matter-container-images-'));
  const formats = [];
  try {
    for (const format of ['jpeg', 'png', 'webp']) {
      const original = await sharp({ create: { width: 1600, height: 800, channels: 4,
        background: { r: 32, g: 64, b: 96, alpha: 1 } } }).toFormat(format).toBuffer();
      const metadata = await sharp(original).metadata();
      assert.equal(metadata.format, format);
      assert.deepEqual([metadata.width, metadata.height], [1600, 800]);
      const decoded = await sharp(original).raw().toBuffer({ resolveWithObject: true });
      assert.deepEqual([decoded.info.width, decoded.info.height], [1600, 800]);
      const target = path.join(directory, 'synthetic.' + format);
      await fs.writeFile(target, original);
      assert.equal(await compressImage(target, 70, 1280), target);
      const compressed = await fs.readFile(target);
      const output = await sharp(compressed).metadata();
      assert.equal(output.format, 'jpeg');
      assert.deepEqual([output.width, output.height], [1280, 640]);
      const pixels = await sharp(compressed).raw().toBuffer({ resolveWithObject: true });
      assert.deepEqual([pixels.info.width, pixels.info.height], [1280, 640]);
      assert.equal((await fs.readdir(directory)).some(name => name.includes('_compressed')), false);
      formats.push({ input: format, originalBytes: original.length, decoded: true,
        output: output.format, width: output.width, height: output.height, outputBytes: compressed.length });
    }
    await assert.rejects(sharp(Buffer.from('synthetic invalid image')).metadata());
    return { formats, invalidInputRejected: true, originalHelperUsed: true };
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.deepEqual(process.argv.slice(2), ['--container']);
  const runtime = await inspectContainerRuntime();
  validateContainerRuntime(runtime);
  const dependencies = await verifyDependencyImports();
  const images = await verifySyntheticImages();
  console.log(JSON.stringify({ status: 'passed', scope: 'Actual server image dependency and synthetic codec compatibility only',
    runtime, dependencies, sharpNativeVersions: sharp.versions, images }, null, 2));
}
