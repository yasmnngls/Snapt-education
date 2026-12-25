import { db } from '../db';
import type { ClassRecord, HandProfile, LectureRecord, SlideRecord } from '../types';

/*
 * A backup is one file: MAGIC, the length of the JSON (4 bytes), the JSON, then every image
 * back to back. The JSON holds image sizes in place of the images. Images stay as Blobs, so a
 * large backup never has to fit in one string.
 */
const MAGIC = 'SNAPTBK1';
const HEADER_BYTES = MAGIC.length + 4;

type ImageRef = { size: number; type: string };
type StoredSlide = Omit<SlideRecord, 'imageBlob'> & { image: ImageRef };
type StoredProfile = Omit<HandProfile, 'sampleBlob'> & { sample?: ImageRef };
type Contents = {
  classes: ClassRecord[];
  lectures: LectureRecord[];
  slides: StoredSlide[];
  profile?: StoredProfile;
};

export type RestoreResult = { added: number; kept: number; handwriting: boolean };

export async function createBackup(): Promise<Blob> {
  const [classes, lectures, slides, profile] = await db.transaction(
    'r',
    [db.classes, db.lectures, db.slides, db.profile],
    () => Promise.all([db.classes.toArray(), db.lectures.toArray(), db.slides.toArray(), db.profile.get('local')]),
  );
  const images: Blob[] = [];
  const store = (image: Blob): ImageRef => {
    images.push(image);
    return { size: image.size, type: image.type };
  };
  const contents: Contents = {
    classes,
    lectures,
    slides: slides.map(({ imageBlob, ...slide }) => ({ ...slide, image: store(imageBlob) })),
  };
  if (profile) {
    const { sampleBlob, ...rest } = profile;
    contents.profile = sampleBlob ? { ...rest, sample: store(sampleBlob) } : rest;
  }
  const json = new TextEncoder().encode(JSON.stringify(contents));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, json.byteLength);
  return new Blob([MAGIC, length.buffer, json, ...images], { type: 'application/octet-stream' });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isText = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
// Any type is fine: a browser leaves it empty when it does not know the file extension.
const isImage = (value: unknown) =>
  isRecord(value) && isNumber(value.size) && value.size >= 0 && isText(value.type);
const hasNumbers = (value: Record<string, unknown>, keys: string[]) => keys.every((key) => isNumber(value[key]));
const isRect = (value: unknown) => isRecord(value) && hasNumbers(value, ['x', 'y', 'w', 'h']);

function isAnnotation(value: unknown) {
  if (!isRecord(value) || !isText(value.id) || !isText(value.color)) return false;
  if (value.type === 'stroke') {
    return (
      isNumber(value.width) &&
      Array.isArray(value.points) &&
      value.points.every((point) => isRecord(point) && hasNumbers(point, ['x', 'y']))
    );
  }
  if (value.type === 'shape') return isText(value.kind) && hasNumbers(value, ['x1', 'y1', 'x2', 'y2', 'width']);
  return (
    value.type === 'text' &&
    isText(value.text) &&
    hasNumbers(value, ['x', 'y', 'size']) &&
    (value.boxWidth === undefined || isNumber(value.boxWidth)) &&
    (value.anchor === undefined || isRect(value.anchor)) &&
    (value.mark === undefined || isRect(value.mark))
  );
}

const isReading = (value: unknown) =>
  isRecord(value) &&
  isNumber(value.readAt) &&
  Array.isArray(value.blocks) &&
  value.blocks.every((block) => isRect(block) && isText(block.id) && isText(block.text)) &&
  Array.isArray(value.dismissedBlockIds) &&
  value.dismissedBlockIds.every(isText);

const isDraftEdits = (value: unknown) =>
  isRecord(value) &&
  Object.values(value).every(
    (edit) =>
      isRecord(edit) &&
      (edit.text === undefined || isText(edit.text)) &&
      (edit.x === undefined || isNumber(edit.x)) &&
      (edit.y === undefined || isNumber(edit.y)),
  );

function isContents(value: unknown): value is Contents {
  if (!isRecord(value)) return false;
  const { classes, lectures, slides, profile } = value;
  if (!Array.isArray(classes) || !Array.isArray(lectures) || !Array.isArray(slides)) return false;
  return (
    classes.every((row) => isRecord(row) && isText(row.id) && isText(row.name) && isNumber(row.createdAt)) &&
    lectures.every(
      (row) => isRecord(row) && isText(row.id) && isText(row.classId) && isText(row.title) && isNumber(row.createdAt),
    ) &&
    slides.every(
      (row) =>
        isRecord(row) &&
        isText(row.id) &&
        isText(row.lectureId) &&
        isNumber(row.order) &&
        isNumber(row.width) &&
        isNumber(row.height) &&
        Array.isArray(row.annotations) &&
        row.annotations.every(isAnnotation) &&
        (row.reading === undefined || isReading(row.reading)) &&
        (row.draftEdits === undefined || isDraftEdits(row.draftEdits)) &&
        isImage(row.image),
    ) &&
    (profile === undefined ||
      (isRecord(profile) &&
        isText(profile.styleId) &&
        isText(profile.inkColor) &&
        (profile.sample === undefined || isImage(profile.sample))))
  );
}

async function readContents(file: Blob) {
  const header = await file.slice(0, HEADER_BYTES).arrayBuffer();
  if (header.byteLength < HEADER_BYTES || new TextDecoder().decode(header.slice(0, MAGIC.length)) !== MAGIC) {
    throw new Error('That is not a Snapt backup. Choose a file that ends in .snapt.');
  }
  const start = HEADER_BYTES + new DataView(header).getUint32(MAGIC.length);
  let contents: unknown;
  try {
    contents = JSON.parse(await file.slice(HEADER_BYTES, start).text());
  } catch {
    contents = null;
  }
  if (isContents(contents)) {
    const images = [...contents.slides.map((slide) => slide.image), contents.profile?.sample];
    const size = images.reduce((sum, image) => sum + (image?.size ?? 0), start);
    if (size === file.size) return { contents, start };
  }
  throw new Error('This backup is damaged or incomplete. Nothing was changed. Try another copy of the file.');
}

/**
 * Adds whatever is missing on this device. Anything already here is left as it is.
 * Slides are read and saved one at a time, so a large backup does not have to fit in memory.
 * If saving stops partway, restoring the same file again adds the rest.
 */
export async function restoreBackup(file: Blob): Promise<RestoreResult> {
  const { contents, start } = await readContents(file);
  let offset = start;
  // Copied into memory, because a slice of the file stops working if the file is moved.
  const load = async ({ size, type }: ImageRef) => {
    const bytes = await file.slice(offset, offset + size).arrayBuffer();
    offset += size;
    return new Blob([bytes], { type });
  };
  const result: RestoreResult = { added: 0, kept: 0, handwriting: false };
  try {
    await db.transaction('rw', [db.classes, db.lectures], async () => {
      const classIds = new Set(await db.classes.toCollection().primaryKeys());
      await db.classes.bulkAdd(contents.classes.filter((row) => !classIds.has(row.id)));
      const lectureIds = new Set(await db.lectures.toCollection().primaryKeys());
      await db.lectures.bulkAdd(contents.lectures.filter((row) => !lectureIds.has(row.id)));
    });
    const here = new Set(await db.slides.toCollection().primaryKeys());
    for (const { image, ...slide } of contents.slides) {
      if (here.has(slide.id)) {
        offset += image.size;
        result.kept += 1;
        continue;
      }
      const imageBlob = await load(image);
      const added = await db.transaction('rw', [db.lectures, db.slides], async () => {
        // The student may have deleted the lecture meanwhile. Its slides would be unreachable.
        if (!(await db.lectures.get(slide.lectureId))) return false;
        await db.slides.add({ ...slide, imageBlob });
        return true;
      });
      here.add(slide.id);
      if (added) result.added += 1;
    }
    if (contents.profile && !(await db.profile.get('local'))) {
      const { sample, ...rest } = contents.profile;
      await db.profile.add({ ...rest, id: 'local', ...(sample ? { sampleBlob: await load(sample) } : {}) });
      result.handwriting = true;
    }
  } catch (error) {
    const full = error instanceof Error && /QuotaExceeded/.test(`${error.name} ${error.message}`);
    throw new Error(
      full
        ? 'The restore stopped early. Free up some space, then restore the same file again to add the rest.'
        : 'The restore stopped early. Choose the same file again to add the rest.',
    );
  }
  return result;
}
