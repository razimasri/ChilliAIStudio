import { loadExamFile, releaseUnusedSources } from './pdfProcessor';
import { publicAsset } from './publicAsset';
import type { ExamFile } from '../types';

// Real bundled samples. The teacher still confirms calibration selections.
const SAMPLE_ANSWER_KEY_40 = 'BACDBCADAABDCADBCAADBCADBCADAABDCADBCADB';
export const REAL_SAMPLE_CONFIGS = {
  cambridge: {
    name: 'IGSample.pdf',
    answerKey: SAMPLE_ANSWER_KEY_40.slice(0, 27),
  },
  ibdp: { name: 'IBSample.pdf', answerKey: SAMPLE_ANSWER_KEY_40.slice(0, 30) },
};
export type SampleVariant = keyof typeof REAL_SAMPLE_CONFIGS;

export async function loadBundledSample(
  variant: SampleVariant,
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  const sample = REAL_SAMPLE_CONFIGS[variant];
  let pages: ExamFile[] = [];
  try {
    progress(`Loading ${sample.name}…`);
    const response = await fetch(publicAsset(`samples/${sample.name}`), {
      signal,
    });
    if (!response.ok)
      throw new Error(`Could not load ${sample.name} (${response.status}).`);
    const file = new File([await response.blob()], sample.name, {
      type: 'application/pdf',
    });
    signal.throwIfAborted();
    pages = await loadExamFile(file, (info) => progress(info.message));
    signal.throwIfAborted();
    const names = [
      'Tanner Moore',
      'Emily Hunt',
      'Foster Holmes',
      'Bailey Alexander',
      'Clara Oswald',
      'Arthur Pendelton',
      'Maya Lin',
      'David Chen',
      'Sophia Rodriguez',
      'Lucas Vance',
      'Hannah Abbott',
      'George Weasley',
      'Fred Weasley',
      'Neville Longbottom',
    ].slice(0, pages.length);
    return {
      pages: pages.map((page) => ({ ...page, isSample: true })),
      names,
      answerKey: sample.answerKey,
    };
  } catch (error) {
    releaseUnusedSources(pages, []);
    throw error;
  }
}
