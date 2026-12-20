import { useCallback, useEffect, useState } from 'react';
import type { EventSummary } from '@sss/shared';
import { CheckCircle2, Gift, ImagePlus, Loader2, Upload } from 'lucide-react';
import { apiGet, apiPost } from '../api/client';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { TextAreaField } from '../components/ui/Input';
import { ErrorState, LoadingState } from '../components/ui/StateDisplay';
import { eventApiPath } from './event-route';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
interface UploadUrlResponse { submissionId: string; uploadUrl: string; requiredHeaders: Record<string, string> }
interface SubmissionResponse { submitted: boolean; description: string }

const removeImageMetadata = async (file: File): Promise<Blob> => {
  const bitmap = await createImageBitmap(file);
  if (bitmap.width * bitmap.height > 25_000_000) {
    bitmap.close();
    throw new Error('Choose an image with fewer than 25 megapixels.');
  }
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not prepare the image.');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('This image could not be prepared.')), 'image/jpeg', 0.86));
};

export const GiftSubmissionPage = ({ event, onProgressUpdated }: { event: EventSummary; onProgressUpdated?: () => void }) => {
  const [submitted, setSubmitted] = useState(false);
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiGet<SubmissionResponse>(eventApiPath(event, '/gift-submission/me'));
      setSubmitted(response.submitted);
      setDescription(response.description);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gift submission could not be loaded.');
    } finally { setLoading(false); }
  }, [event.id, event.orgId]);

  useEffect(() => { void load(); }, [load]);

  const submit = async () => {
    if (!file || saving) return;
    setSaving(true);
    setError(null);
    try {
      const image = await removeImageMetadata(file);
      if (image.size > MAX_UPLOAD_BYTES) throw new Error('The prepared image is larger than 8 MB. Choose a smaller image.');
      const upload = await apiPost<UploadUrlResponse>(eventApiPath(event, '/gift-submission/upload-url'), { contentType: 'image/jpeg' });
      const uploaded = await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.requiredHeaders, body: image, signal: AbortSignal.timeout(60_000) });
      if (!uploaded.ok) throw new Error('The image upload failed. Please try again.');
      await apiPost<{ submitted: true }>(eventApiPath(event, '/gift-submission/complete'), { submissionId: upload.submissionId, description: description.trim() });
      setSubmitted(true);
      setFile(null);
      onProgressUpdated?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gift submission could not be saved.');
    } finally { setSaving(false); }
  };

  if (loading) return <LoadingState label="Loading your gift submission…" />;
  if (!event.isParticipant) return <ErrorState message="Join this event before submitting a gift." />;
  if (!event.hasAssignments) return <Card><p style={{ margin: 0 }}>Gift submissions open after the Host generates Secret Santa matches.</p></Card>;

  return <div style={{ display: 'grid', gap: '1rem' }}>
    <Card dark style={{ background: 'linear-gradient(135deg, #153e37 0%, #12304b 62%, #641e2b 100%)' }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: '.6rem', color: '#fff', margin: '0 0 .5rem' }}><Gift size={21} /> Anonymous gift submission</h2>
      <p style={{ color: 'var(--color-ice-200)', margin: 0 }}>Submit a photo and optional note for your assigned recipient. Other participants see it during the Reveal Party without seeing who submitted it.</p>
    </Card>
    {submitted && <Card role="status"><p style={{ display: 'flex', alignItems: 'center', gap: '.5rem', margin: 0, color: 'var(--color-pine-700)' }}><CheckCircle2 size={18} /> Your gift submission is saved. Submitting another photo replaces it.</p></Card>}
    {error && <Card role="alert"><p>{error}</p></Card>}
    <Card>
      <label htmlFor="gift-image" style={{ display: 'flex', alignItems: 'center', gap: '.55rem', fontWeight: 700, color: 'var(--color-navy-900)' }}><ImagePlus size={18} /> Gift image</label>
      <input id="gift-image" type="file" accept="image/jpeg,image/png,image/webp" onChange={(change) => setFile(change.target.files?.[0] ?? null)} style={{ display: 'block', marginTop: '.75rem' }} />
      <p style={{ margin: '.4rem 0 0', color: 'var(--color-ink-500)', fontSize: 'var(--text-xs)' }}>JPG, PNG or WebP, up to 8 MB. The image is resized and metadata is removed before upload.</p>
      {file && file.size > MAX_UPLOAD_BYTES && <p role="alert" style={{ color: 'var(--color-danger-700, #9b1c1c)' }}>Choose an image smaller than 8 MB.</p>}
      <TextAreaField id="gift-description" label="Optional note for the Reveal Party" value={description} maxLength={500} rows={3} onChange={(change) => setDescription(change.target.value)} />
      <Button type="button" variant="primary" disabled={!file || saving || file.size > MAX_UPLOAD_BYTES} onClick={() => void submit()} style={{ marginTop: '.8rem' }}>
        {saving ? <Loader2 size={16} /> : <Upload size={16} />}<span>{saving ? 'Uploading…' : submitted ? 'Replace submission' : 'Submit gift anonymously'}</span>
      </Button>
    </Card>
  </div>;
};
