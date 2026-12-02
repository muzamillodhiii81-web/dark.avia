import { type ChangeEvent, type FormEvent, useState } from 'react';
import {
  Check,
  Coins,
  Copy,
  ImagePlus,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_BITGET_NETWORK_LABEL,
  DEFAULT_JAZZCASH_TILL_ID,
  formatCurrencyAmount,
  formatUsd,
  isSafeScreenshotDataUrl,
  validateTransactionRef,
  type GlobalPaymentMethodId,
  type SupportedCurrencyCode,
} from '../lib/billing';
import type { PublicPaymentConfig } from '../lib/firestoreStore';
import type { SelectedPurchase } from './BillingStoreView';

interface CheckoutModalProps {
  item: SelectedPurchase | null;
  paymentConfig: PublicPaymentConfig | null;
  onClose: () => void;
  onSubmitManualPayment: (params: {
    item: SelectedPurchase;
    currency: SupportedCurrencyCode;
    paymentMethod: GlobalPaymentMethodId;
    transactionRef: string;
    senderAccount: string;
    screenshotDataUrl: string;
  }) => Promise<void>;
}

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function compressPaymentScreenshot(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Please upload a JPG, PNG, or WEBP screenshot image.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image is too large (max 10 MB).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid screenshot image file.'));
    el.src = rawDataUrl;
  });

  const maxDim = 760;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.max(1, Math.round((height * maxDim) / width));
      width = maxDim;
    } else {
      width = Math.max(1, Math.round((width * maxDim) / height));
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for image processing.');
  }
  ctx.fillStyle = '#0b0c18';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.72;
  let output = canvas.toDataURL('image/jpeg', quality);
  while (output.length > 200000 && quality > 0.25) {
    quality -= 0.12;
    output = canvas.toDataURL('image/jpeg', quality);
  }

  if (!isSafeScreenshotDataUrl(output)) {
    throw new Error('Screenshot is still too large after compression. Please crop or pick a smaller screenshot.');
  }
  return output;
}

export function CheckoutModal({
  item,
  paymentConfig,
  onClose,
  onSubmitManualPayment,
}: CheckoutModalProps) {
  const [method, setMethod] = useState<GlobalPaymentMethodId>('jazzcash_till');
  const [transactionRef, setTransactionRef] = useState('');
  const [senderAccount, setSenderAccount] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [processingImage, setProcessingImage] = useState(false);
  const [copiedField, setCopiedField] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!item) return null;
  const activeItem = item;

  const tillId = paymentConfig?.jazzCashTillId?.trim() || DEFAULT_JAZZCASH_TILL_ID;
  const jazzCashTitle = paymentConfig?.jazzCashTitle?.trim() || '';
  const bitgetAddress = paymentConfig?.bitgetBnbAddress?.trim() || '';
  const bitgetNetwork = paymentConfig?.bitgetNetworkLabel?.trim() || DEFAULT_BITGET_NETWORK_LABEL;

  const pkrDisplay = formatCurrencyAmount(activeItem.amountUsd, 'PKR');
  const usdDisplay = `${formatUsd(activeItem.amountUsd)} USDT`;
  const activeDisplayPrice = method === 'jazzcash_till' ? pkrDisplay : usdDisplay;
  const activeCurrency: SupportedCurrencyCode = method === 'jazzcash_till' ? 'PKR' : 'USD';

  function resetAndClose() {
    setTransactionRef('');
    setSenderAccount('');
    setScreenshotDataUrl('');
    setScreenshotName('');
    setCopiedField('');
    setError('');
    onClose();
  }

  async function handleCopy(keyId: string, value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(keyId);
      window.setTimeout(() => setCopiedField(''), 1800);
    } catch {
      // Clipboard blocked in sandboxed iframe
    }
  }

  async function handleScreenshotPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setProcessingImage(true);
    try {
      const compressed = await compressPaymentScreenshot(file);
      setScreenshotDataUrl(compressed);
      setScreenshotName(file.name);
    } catch (err) {
      setScreenshotDataUrl('');
      setScreenshotName('');
      setError(err instanceof Error ? err.message : 'Unable to process screenshot.');
    } finally {
      setProcessingImage(false);
      e.target.value = '';
    }
  }

  async function handleSubmitProof(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!screenshotDataUrl || !isSafeScreenshotDataUrl(screenshotDataUrl)) {
      setError('Please upload your payment receipt screenshot first.');
      return;
    }
    if (!validateTransactionRef(transactionRef)) {
      setError('Enter your JazzCash TID or Bitget TxHash (at least 4 characters).');
      return;
    }

    setBusy(true);
    try {
      await onSubmitManualPayment({
        item: activeItem,
        currency: activeCurrency,
        paymentMethod: method,
        transactionRef: transactionRef.trim(),
        senderAccount: senderAccount.trim(),
        screenshotDataUrl,
      });
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit payment screenshot.');
    } finally {
      setBusy(false);
    }
  }

  function renderCopyRow(label: string, value: string, keyId: string) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0d0e1c] border border-white/10 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-[11px] text-[#9b96b8]">{label}</p>
          <p className="text-sm font-mono font-bold text-white break-all mt-0.5">{value}</p>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy(keyId, value)}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#1f1c36] text-[#d9d4f0] hover:text-white border border-white/10 cursor-pointer"
          aria-label={`Copy ${label}`}
        >
          {copiedField === keyId ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#2be9b5]" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div className="relative w-full max-w-xl rounded-2xl border border-white/15 bg-[#151226] p-5 sm:p-6 shadow-2xl space-y-5 my-auto max-h-[92dvh] overflow-y-auto">
        <button
          type="button"
          onClick={resetAndClose}
          aria-label="Close checkout dialog"
          className="absolute top-4 right-4 p-2 rounded-lg text-[#aca9c5] hover:text-white hover:bg-white/10 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="pr-8">
          <h2 id="checkout-modal-title" className="font-display text-2xl font-extrabold text-white">
            Pay & Upload Screenshot
          </h2>
          <p className="text-xs text-[#aca9c5] mt-1">
            Pay via JazzCash Till ID (PKR) or Bitget BNB Smart Chain (BEP-20) and send your screenshot
          </p>
        </div>

        {/* Selected Subscription Summary */}
        <div className="rounded-xl border border-white/12 bg-[#0f0f1f] p-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-display text-base font-bold text-white truncate">
              {activeItem.title}
            </p>
            <p className="text-xs text-[#aca9c5] mt-0.5">{activeItem.subtitle}</p>
          </div>
          <div className="text-right shrink-0">
            <p className="font-display text-2xl font-extrabold tabular-nums text-white">
              {activeDisplayPrice}
            </p>
            <p className="text-[11px] font-mono text-[#2be9b5]">
              {method === 'jazzcash_till' ? `PKR (${formatUsd(activeItem.amountUsd)})` : 'BNB Smart Chain'}
            </p>
          </div>
        </div>

        {/* 2 Payment Method Tabs: JazzCash Till ID & Bitget BNB Chain */}
        <div className="grid grid-cols-2 gap-2.5" role="tablist" aria-label="Payment methods">
          <button
            type="button"
            role="tab"
            aria-selected={method === 'jazzcash_till'}
            onClick={() => {
              setMethod('jazzcash_till');
              setError('');
            }}
            className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border text-xs sm:text-sm font-bold transition cursor-pointer ${
              method === 'jazzcash_till'
                ? 'border-[#ff5a89] bg-[#2a1632] text-white'
                : 'border-white/10 bg-[#121223] text-[#aca9c5] hover:text-white hover:border-white/25'
            }`}
          >
            <Smartphone className="w-4 h-4 shrink-0 text-[#ff8eb0]" aria-hidden="true" />
            <span>JazzCash Till ID (PKR)</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={method === 'bitget_bnb'}
            onClick={() => {
              setMethod('bitget_bnb');
              setError('');
            }}
            className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border text-xs sm:text-sm font-bold transition cursor-pointer ${
              method === 'bitget_bnb'
                ? 'border-[#2be9b5] bg-[#10262b] text-white'
                : 'border-white/10 bg-[#121223] text-[#aca9c5] hover:text-white hover:border-white/25'
            }`}
          >
            <Coins className="w-4 h-4 shrink-0 text-[#2be9b5]" aria-hidden="true" />
            <span>Bitget · BNB Chain</span>
          </button>
        </div>

        {/* Step 1: Payment Instructions */}
        <div className="rounded-xl border border-white/10 bg-[#111324] p-4 space-y-3">
          {method === 'jazzcash_till' ? (
            <>
              <p className="text-xs font-bold text-white">
                1. Send <span className="text-[#2be9b5] font-mono">{pkrDisplay}</span> to JazzCash Till ID
              </p>
              {renderCopyRow('JazzCash Till ID (PKR Received Here)', tillId, 'till')}
              {jazzCashTitle && (
                <p className="text-xs text-[#c5c1dc]">
                  Merchant Name: <strong className="text-white">{jazzCashTitle}</strong>
                </p>
              )}
              <p className="text-[11px] text-[#aca9c5] leading-relaxed">
                Open JazzCash App → Pay via Till ID (or dial <span className="font-mono text-white">*786*10#</span>), enter Till ID <span className="font-mono text-white">{tillId}</span>, pay <span className="font-mono text-white">{pkrDisplay}</span>, then take a screenshot of your receipt.
              </p>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-white">
                  1. Send <span className="text-[#2be9b5] font-mono">{usdDisplay}</span> via Bitget
                </p>
                <span className="text-[11px] font-mono text-[#ffc88b]">{bitgetNetwork}</span>
              </div>
              {bitgetAddress ? (
                <>
                  {renderCopyRow('Bitget BNB Smart Chain (BEP-20) Address', bitgetAddress, 'bnb')}
                  <p className="text-[11px] text-[#aca9c5] leading-relaxed">
                    Send exact USDT on <strong className="text-white">BNB Smart Chain (BEP-20)</strong> only, then upload your Bitget / wallet payment screenshot below.
                  </p>
                </>
              ) : (
                <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-400/25 rounded-lg px-3 py-2 leading-relaxed">
                  Owner needs to save their valid Bitget BNB Smart Chain (<span className="font-mono">0x...</span>) deposit address inside <strong className="text-white">Admin Panel → Payment Methods</strong>. Meanwhile, you can pay instantly via JazzCash Till ID (<span className="font-mono">{tillId}</span>).
                </p>
              )}
            </>
          )}

          {paymentConfig?.supportWhatsapp && (
            <p className="text-[11px] text-[#9b96b8] pt-2 border-t border-white/8">
              Support WhatsApp: <span className="font-mono text-white">{paymentConfig.supportWhatsapp}</span>
            </p>
          )}
        </div>

        {/* Step 2: Upload Payment Screenshot + TID/TxHash */}
        <form onSubmit={handleSubmitProof} className="space-y-3.5">
          <p className="text-xs font-bold text-white">
            2. Upload Payment Screenshot & Enter Reference
          </p>

          {/* Screenshot Upload Area */}
          <div>
            <label
              htmlFor="paymentScreenshotInput"
              className="block text-xs font-semibold text-[#dcd6ee] mb-1.5"
            >
              Payment Receipt Screenshot (Required)
            </label>

            {screenshotDataUrl ? (
              <div className="rounded-xl border border-emerald-400/35 bg-[#0f1622] p-3 flex items-center gap-3">
                <img
                  src={screenshotDataUrl}
                  alt="Uploaded payment receipt preview"
                  className="w-16 h-16 rounded-lg object-cover border border-white/15 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-emerald-300 truncate">
                    Screenshot ready ({screenshotName || 'receipt.jpg'})
                  </p>
                  <p className="text-[11px] text-[#aca9c5] mt-0.5">
                    Owner will verify this receipt and activate your plan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setScreenshotDataUrl('');
                    setScreenshotName('');
                  }}
                  aria-label="Remove uploaded screenshot"
                  className="p-2 rounded-lg text-rose-300 hover:bg-rose-950/50 transition cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <label
                htmlFor="paymentScreenshotInput"
                className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/25 bg-[#121224] hover:border-[#2be9b5] px-4 py-5 text-center transition cursor-pointer"
              >
                <ImagePlus className="w-6 h-6 text-[#2be9b5]" aria-hidden="true" />
                <span className="text-xs font-bold text-white">
                  {processingImage ? 'Compressing screenshot...' : 'Click to Upload Payment Screenshot'}
                </span>
                <span className="text-[11px] text-[#9b96b8]">
                  JPG, PNG, or WEBP receipt from JazzCash or Bitget
                </span>
              </label>
            )}

            <input
              id="paymentScreenshotInput"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleScreenshotPick(e)}
              className="sr-only"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="txRefInput" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                {method === 'jazzcash_till' ? 'JazzCash TID / Reference #' : 'Bitget TxHash / Order ID'}
              </label>
              <input
                id="txRefInput"
                type="text"
                required
                minLength={4}
                maxLength={140}
                value={transactionRef}
                onChange={(e) => setTransactionRef(e.target.value)}
                placeholder={method === 'jazzcash_till' ? 'e.g. 09283746152' : 'e.g. 0x8a9f... or TxHash'}
                className="w-full h-10 rounded-xl bg-[#1b1b2f] border border-white/15 px-3 text-sm font-mono text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
              />
            </div>

            <div>
              <label htmlFor="senderAcctInput" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                Your Name / Mobile Number (Optional)
              </label>
              <input
                id="senderAcctInput"
                type="text"
                maxLength={100}
                value={senderAccount}
                onChange={(e) => setSenderAccount(e.target.value)}
                placeholder="e.g. Ali · 0300-XXXXXXX"
                className="w-full h-10 rounded-xl bg-[#1b1b2f] border border-white/15 px-3 text-sm text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || processingImage}
            className="w-full h-11 rounded-xl text-sm font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            {busy ? 'Sending Screenshot...' : `Send Payment Screenshot (${activeDisplayPrice})`}
          </button>
        </form>
      </div>
    </div>
  );
}
