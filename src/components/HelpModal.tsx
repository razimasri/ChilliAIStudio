import { useEffect, useRef, useState } from 'react';
import { publicAsset } from '../utils/publicAsset';
import { X, LoaderCircle } from 'lucide-react';
import { Dialog } from './Dialog';
import { APP_VERSION, RELEASE_NAME } from '../utils/release';
import type { SampleVariant } from '../utils/sampleData';

type HelpTab = 'guide' | 'about';

export function HelpModal({
  onClose,
  onLoadSample,
}: {
  onClose: () => void;
  onLoadSample?: (
    variant: SampleVariant,
    signal: AbortSignal,
    progress: (message: string) => void,
  ) => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState<HelpTab>('guide');
  const tabs = useRef<Record<HelpTab, HTMLButtonElement | null>>({
    guide: null,
    about: null,
  });
  const sampleRequest = useRef<AbortController | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [sampleStatus, setSampleStatus] = useState('');
  const [sampleError, setSampleError] = useState('');
  useEffect(() => () => sampleRequest.current?.abort(), []);
  const closeGuide = () => {
    sampleRequest.current?.abort();
    onClose();
  };
  const loadSample = async (variant: SampleVariant) => {
    if (!onLoadSample || loadingSample) return;
    const controller = new AbortController();
    sampleRequest.current = controller;
    setLoadingSample(true);
    setSampleError('');
    setSampleStatus('Loading sample…');
    try {
      await onLoadSample(variant, controller.signal, (message) => {
        if (!controller.signal.aborted) setSampleStatus(message);
      });
      if (!controller.signal.aborted) onClose();
    } catch (error) {
      if (!controller.signal.aborted)
        setSampleError(
          error instanceof Error ? error.message : 'Could not load the sample.',
        );
    } finally {
      if (!controller.signal.aborted) setLoadingSample(false);
    }
  };

  return (
    <Dialog
      titleId="help-title"
      onClose={closeGuide}
      className="max-w-2xl h-[min(40rem,calc(100dvh-1.5rem))] sm:h-[min(40rem,calc(100dvh-3rem))] flex flex-col overflow-hidden"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 p-4 sm:px-5">
        <div className="flex items-center gap-2">
          <img
            src={publicAsset('icons/printmark.png')}
            alt="ChilliMark logo"
            className="w-8 h-8 rounded bg-white p-0.5 object-contain"
          />
          <h2 id="help-title" className="font-bold text-xl">
            ChilliMark
          </h2>
        </div>
        <button
          onClick={closeGuide}
          aria-label="Close guide"
          className="min-h-11 min-w-11 rounded-lg hover:bg-[#571622]"
        >
          <X className="w-5 h-5 mx-auto" />
        </button>
      </div>
      <div
        role="tablist"
        aria-label="Help"
        className="flex shrink-0 border-b border-[#571622] px-4 sm:px-5"
      >
        {(['guide', 'about'] as const).map((tab) => (
          <button
            key={tab}
            ref={(element) => {
              tabs.current[tab] = element;
            }}
            id={'help-' + tab + '-tab'}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            aria-controls={'help-' + tab + '-panel'}
            tabIndex={activeTab === tab ? 0 : -1}
            onClick={() => setActiveTab(tab)}
            onKeyDown={(event) => {
              if (
                !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
              )
                return;
              event.preventDefault();
              const next =
                event.key === 'Home'
                  ? 'guide'
                  : event.key === 'End'
                    ? 'about'
                    : tab === 'guide'
                      ? 'about'
                      : 'guide';
              setActiveTab(next);
              tabs.current[next]?.focus();
            }}
            className={
              'min-h-11 flex-1 border-b-2 px-4 text-sm font-semibold ' +
              (activeTab === tab
                ? 'border-[#f3b0ba] text-white'
                : 'border-transparent text-[#b1a1a4] hover:text-white')
            }
          >
            {tab === 'guide' ? 'Guide' : 'About'}
          </button>
        ))}
      </div>
      <div
        id="help-guide-panel"
        role="tabpanel"
        aria-labelledby="help-guide-tab"
        tabIndex={0}
        hidden={activeTab !== 'guide'}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5"
      >
        <ol className="list-decimal pl-5 space-y-4 text-sm leading-relaxed text-[#d8c7ca]">
          <li>
            <strong className="text-white">Add your sheets.</strong> Choose
            files, tap the camera icon, or try a sample below. For camera scans,
            change sheets during the countdown and choose Finish when done.
          </li>
          <li>
            <strong className="text-white">Enter your answer key.</strong> Use
            one letter per question. Names are optional; keep them in page
            order.
          </li>
          <li>
            <strong className="text-white">Select the answer grid.</strong>{' '}
            Check the suggested area, or draw around all the answer boxes on the
            first page. Choose Next: Select Box.
          </li>
          <li>
            <strong className="text-white">Select an empty box.</strong> Check
            the suggested box, or draw around one unmarked answer box. Choose
            Mark Exams when it is ready.
          </li>
          <li>
            <strong className="text-white">Check uncertain answers.</strong> Tap
            the student’s answer, Blank or Unclear. Check for faint pencil
            before choosing Blank. Use Previous to change a choice.
          </li>
          <li>
            <strong className="text-white">Save your results.</strong> View the
            class summary or marked sheets, then download your reports.
          </li>
        </ol>
        <p className="mt-4 text-sm text-[#b1a1a4]">
          Use clear scans and dark marks for best results.
        </p>
        <section
          aria-labelledby="sample-title"
          className="mt-5 border-t border-[#571622] pt-4 space-y-2"
        >
          <h3 id="sample-title" className="font-semibold">
            Try a sample
          </h3>
          {onLoadSample ? (
            <>
              <p className="text-sm text-[#b1a1a4]">
                Loads sample scans, names and an answer key, replacing the
                current setup.
              </p>
              <select
                aria-label="Load sample"
                value=""
                disabled={loadingSample}
                onChange={(event) =>
                  void loadSample(event.target.value as SampleVariant)
                }
                className="min-h-11 w-full rounded-lg border border-[#7a2030] bg-[#18090b] px-3 text-sm disabled:opacity-40"
              >
                <option value="" disabled>
                  Load sample
                </option>
                <option value="cambridge">Cambridge IGCSE · 27 answers</option>
                <option value="ibdp">IBDP · 30 answers</option>
              </select>
              {loadingSample && (
                <p
                  role="status"
                  className="flex items-center gap-2 text-sm text-[#d8c7ca]"
                >
                  <LoaderCircle
                    className="h-4 w-4 shrink-0 animate-spin"
                    aria-hidden="true"
                  />
                  {sampleStatus}
                </p>
              )}
              {sampleError && (
                <p role="alert" className="text-sm text-rose-300">
                  {sampleError}
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-[#b1a1a4]">
              Return to setup to load sample scans and an answer key.
            </p>
          )}
        </section>
      </div>
      <div
        id="help-about-panel"
        role="tabpanel"
        aria-labelledby="help-about-tab"
        tabIndex={0}
        hidden={activeTab !== 'about'}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4 text-sm leading-relaxed text-[#d8c7ca]"
      >
        <img
          src={publicAsset('icons/Banner.png')}
          alt="ChilliMark banner"
          className="w-full h-auto rounded-lg bg-white p-2"
        />
        <div>
          <p className="font-semibold text-[#f3b0ba]">
            v{APP_VERSION} {RELEASE_NAME}
          </p>
          <p className="mt-2">
            Mark IBDP and Cambridge IGCSE multiple-choice sheets from PDFs,
            images or camera photos.
          </p>
        </div>
        <p>No QR codes or fixed templates are needed.</p>
        <section
          aria-labelledby="help-privacy-title"
          className="rounded-xl border border-emerald-800/60 bg-emerald-950/30 p-4 space-y-2"
        >
          <h3
            id="help-privacy-title"
            className="font-semibold text-emerald-200"
          >
            Your files stay in your browser
          </h3>
          <p>
            All marking and report creation happen in your browser. Your scans,
            student names and results are not uploaded to a server or stored
            there.
          </p>
          <p>
            Your work is held in this page’s memory and is not saved between
            visits. Download results you want to keep before refreshing or
            closing the page.
          </p>
        </section>
      </div>
      <div className="shrink-0 border-t border-[#571622] p-3 sm:px-5">
        <button
          onClick={closeGuide}
          className="btn btn-primary min-h-11 w-full sm:w-auto"
        >
          Got it
        </button>
      </div>
    </Dialog>
  );
}
