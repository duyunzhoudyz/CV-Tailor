import React, { useEffect, useRef, useState } from 'react';
import {
  RiCheckLine,
  RiCloseLine,
  RiDeleteBinLine,
  RiRefreshLine,
  RiUpload2Line,
  RiUser3Line,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Switch } from '@/components/base/switch/switch';
import { Slider } from '@/components/base/slider/slider';
import { deleteAvatarBlob, saveAvatarBlob } from '@/core/storageRepository';
import { cx } from '@/utils/cx';

export type AvatarShape = 'rounded' | 'circle' | 'square';

export interface AvatarUploadCardProps {
  docId: string;
  avatarUrl: string | null;
  showAvatar: boolean;
  avatarShape: AvatarShape;
  onAvatarChange: (nextUrl: string | null) => void;
  onShowAvatarChange: (show: boolean) => void;
  onAvatarShapeChange: (shape: AvatarShape) => void;
}

export interface PortraitCropOptions {
  zoom: number;
  offsetX: number;
  offsetY: number;
  outWidth?: number;
  outHeight?: number;
}

export interface PortraitCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface PortraitCropRectOptions {
  zoom: number;
  offsetX: number;
  offsetY: number;
  targetAspect?: number;
}

export const ALLOWED_AVATAR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);
export const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024;
const DEFAULT_PORTRAIT_WIDTH = 250;
const DEFAULT_PORTRAIT_HEIGHT = 350;
const DEFAULT_PORTRAIT_ASPECT = DEFAULT_PORTRAIT_WIDTH / DEFAULT_PORTRAIT_HEIGHT;
const PORTRAIT_JPEG_QUALITY = 0.86;
const MIN_ZOOM = 1;
const MAX_ZOOM = 2.5;
const PAN_EPSILON_PX = 0.5;

const SHAPE_RADIUS_CLASS: Record<AvatarShape, string> = {
  rounded: 'rounded-xl',
  circle: 'rounded-full',
  square: 'rounded-none',
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function validateAvatarFile(file: File): string | null {
  if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type)) {
    return '仅支持 JPG、PNG 或 WebP 格式的证件照图片。';
  }
  if (file.size > MAX_AVATAR_FILE_BYTES) {
    return '图片体积超过 5MB 上限，请压缩后重新上传。';
  }
  return null;
}

/**
 * Computes the source crop rectangle in natural image coordinates, strictly clamped
 * within [0, imgWidth] x [0, imgHeight] so neither preview nor export can show white bars.
 */
export function computePortraitCropRect(
  imgWidth: number,
  imgHeight: number,
  options: PortraitCropRectOptions
): PortraitCropRect {
  const srcWidth = Math.max(1, Number.isFinite(imgWidth) ? imgWidth : 1);
  const srcHeight = Math.max(1, Number.isFinite(imgHeight) ? imgHeight : 1);
  const targetAspect =
    options.targetAspect !== undefined &&
    Number.isFinite(options.targetAspect) &&
    options.targetAspect > 0
      ? options.targetAspect
      : DEFAULT_PORTRAIT_ASPECT;

  const zoom = clamp(options.zoom, MIN_ZOOM, MAX_ZOOM);
  const offsetXRatio = clamp(options.offsetX, -100, 100) / 100;
  const offsetYRatio = clamp(options.offsetY, -100, 100) / 100;

  const srcAspect = srcWidth / srcHeight;
  let baseWidth: number;
  let baseHeight: number;
  if (srcAspect >= targetAspect) {
    baseHeight = srcHeight;
    baseWidth = Math.min(srcWidth, srcHeight * targetAspect);
  } else {
    baseWidth = srcWidth;
    baseHeight = Math.min(srcHeight, srcWidth / targetAspect);
  }

  const sw = Math.min(srcWidth, baseWidth / zoom);
  const sh = Math.min(srcHeight, baseHeight / zoom);
  const maxShiftX = Math.max(0, (srcWidth - sw) / 2);
  const maxShiftY = Math.max(0, (srcHeight - sh) / 2);

  // Positive offset moves the image right/down inside the frame, which shifts the source window left/up.
  const sx = clamp((srcWidth - sw) / 2 - offsetXRatio * maxShiftX, 0, Math.max(0, srcWidth - sw));
  const sy = clamp((srcHeight - sh) / 2 - offsetYRatio * maxShiftY, 0, Math.max(0, srcHeight - sh));

  return {
    sx,
    sy,
    sw: Math.min(sw, srcWidth - sx),
    sh: Math.min(sh, srcHeight - sy),
  };
}

/**
 * Pure client-side Canvas cropper for 25:35 standard portrait photos (default 250x350 JPEG).
 * Returns an empty string when Canvas 2D / toDataURL is unavailable (e.g. headless jsdom),
 * allowing callers to fall back to the original FileReader DataURL.
 */
export function cropImageToPortraitDataUrl(
  img: { width: number; height: number } & CanvasImageSource,
  options: PortraitCropOptions
): string {
  if (typeof document === 'undefined') return '';

  const outWidth = Math.max(1, Math.round(options.outWidth ?? DEFAULT_PORTRAIT_WIDTH));
  const outHeight = Math.max(1, Math.round(options.outHeight ?? DEFAULT_PORTRAIT_HEIGHT));
  const srcWidth = Math.max(1, img.width);
  const srcHeight = Math.max(1, img.height);

  const { sx, sy, sw, sh } = computePortraitCropRect(srcWidth, srcHeight, {
    zoom: options.zoom,
    offsetX: options.offsetX,
    offsetY: options.offsetY,
    targetAspect: outWidth / outHeight,
  });

  try {
    const canvas = document.createElement('canvas');
    canvas.width = outWidth;
    canvas.height = outHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // Fill white print background before encoding JPEG so transparent PNGs never turn black.
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, outWidth, outHeight);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outWidth, outHeight);

    const dataUrl = canvas.toDataURL('image/jpeg', PORTRAIT_JPEG_QUALITY);
    return dataUrl && dataUrl.startsWith('data:image/') ? dataUrl : '';
  } catch {
    return '';
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('EMPTY_FILE_READ_RESULT'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FILE_READ_ERROR'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const image = new Image();
    image.onload = () => {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        resolve(image);
      } else {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

export const AvatarUploadCard: React.FC<AvatarUploadCardProps> = ({
  docId,
  avatarUrl,
  showAvatar,
  avatarShape,
  onAvatarChange,
  onShowAvatarChange,
  onAvatarShapeChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const docIdRef = useRef<string>(docId);
  const opSeqRef = useRef<number>(0);
  // Keep docIdRef in sync during render so in-flight awaits see document switches immediately.
  docIdRef.current = docId;

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingRawDataUrl, setPendingRawDataUrl] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<HTMLImageElement | null>(null);
  const [canvasPreviewReady, setCanvasPreviewReady] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const [offsetX, setOffsetX] = useState<number>(0);
  const [offsetY, setOffsetY] = useState<number>(0);
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Invalidate in-flight async operations and clear draft state when switching documents.
  useEffect(() => {
    opSeqRef.current += 1;
    setPendingRawDataUrl(null);
    setPendingImage(null);
    setCanvasPreviewReady(false);
    setErrorMessage(null);
    setIsApplying(false);
    setIsDeleting(false);
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
  }, [docId]);

  const naturalWidth = pendingImage?.naturalWidth ?? 0;
  const naturalHeight = pendingImage?.naturalHeight ?? 0;
  const previewCropRect =
    naturalWidth > 0 && naturalHeight > 0
      ? computePortraitCropRect(naturalWidth, naturalHeight, {
          zoom,
          offsetX,
          offsetY,
          targetAspect: DEFAULT_PORTRAIT_ASPECT,
        })
      : null;

  const canPanX = previewCropRect
    ? naturalWidth - previewCropRect.sw > PAN_EPSILON_PX
    : zoom > MIN_ZOOM;
  const canPanY = previewCropRect
    ? naturalHeight - previewCropRect.sh > PAN_EPSILON_PX
    : zoom > MIN_ZOOM;

  const cropSx = previewCropRect?.sx ?? null;
  const cropSy = previewCropRect?.sy ?? null;
  const cropSw = previewCropRect?.sw ?? null;
  const cropSh = previewCropRect?.sh ?? null;

  // Render live 1:1 WYSIWYG crop preview onto canvas using the exact same source rect as export.
  useEffect(() => {
    if (
      !pendingRawDataUrl ||
      !pendingImage ||
      cropSx === null ||
      cropSy === null ||
      cropSw === null ||
      cropSh === null
    ) {
      setCanvasPreviewReady(false);
      return;
    }
    const canvas = previewCanvasRef.current;
    if (!canvas) {
      setCanvasPreviewReady(false);
      return;
    }
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setCanvasPreviewReady(false);
        return;
      }
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(
        pendingImage,
        cropSx,
        cropSy,
        cropSw,
        cropSh,
        0,
        0,
        canvas.width,
        canvas.height
      );
      setCanvasPreviewReady(true);
    } catch {
      setCanvasPreviewReady(false);
    }
  }, [pendingRawDataUrl, pendingImage, cropSx, cropSy, cropSw, cropSh]);

  const resetCropControls = () => {
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
  };

  const handleOpenFilePicker = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset input value so selecting the same file twice still fires onChange.
    event.target.value = '';
    if (!file) return;

    const validationError = validateAvatarFile(file);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    const targetDocId = docIdRef.current;
    const seq = ++opSeqRef.current;
    const isStale = () => docIdRef.current !== targetDocId || opSeqRef.current !== seq;

    setErrorMessage(null);
    try {
      const rawDataUrl = await readFileAsDataUrl(file);
      if (isStale()) return;

      setPendingRawDataUrl(rawDataUrl);
      setPendingImage(null);
      setCanvasPreviewReady(false);
      resetCropControls();

      const loadedImage = await loadHtmlImage(rawDataUrl);
      if (isStale()) return;

      setPendingImage(loadedImage);
    } catch {
      if (!isStale()) {
        setErrorMessage('读取图片失败，请重新选择有效的证件照文件。');
      }
    }
  };

  const handleCancelCrop = () => {
    opSeqRef.current += 1;
    setPendingRawDataUrl(null);
    setPendingImage(null);
    setCanvasPreviewReady(false);
    resetCropControls();
  };

  const handleConfirmCrop = async () => {
    if (!pendingRawDataUrl || isApplying) return;

    const targetDocId = docIdRef.current;
    const seq = ++opSeqRef.current;
    const isStale = () => docIdRef.current !== targetDocId || opSeqRef.current !== seq;

    setIsApplying(true);
    setErrorMessage(null);
    try {
      let finalDataUrl = '';
      if (pendingImage && pendingImage.naturalWidth > 0 && pendingImage.naturalHeight > 0) {
        finalDataUrl = cropImageToPortraitDataUrl(
          Object.assign(pendingImage, {
            width: pendingImage.naturalWidth,
            height: pendingImage.naturalHeight,
          }),
          { zoom, offsetX, offsetY }
        );
      }

      const resolvedUrl = finalDataUrl || pendingRawDataUrl;
      const saved = await saveAvatarBlob(targetDocId, resolvedUrl);
      if (isStale()) return;

      if (!saved) {
        setErrorMessage(
          '本地浏览器禁止写入图片存储（可能处于无痕受限模式），照片未保存。'
        );
        return;
      }

      onAvatarChange(resolvedUrl);
      setPendingRawDataUrl(null);
      setPendingImage(null);
      setCanvasPreviewReady(false);
      resetCropControls();
    } catch {
      if (!isStale()) {
        setErrorMessage('保存证件照失败，请重试。');
      }
    } finally {
      if (!isStale()) {
        setIsApplying(false);
      }
    }
  };

  const handleDeleteAvatar = async () => {
    if (isDeleting) return;

    const targetDocId = docIdRef.current;
    const seq = ++opSeqRef.current;
    const isStale = () => docIdRef.current !== targetDocId || opSeqRef.current !== seq;

    setIsDeleting(true);
    setErrorMessage(null);
    try {
      const deleted = await deleteAvatarBlob(targetDocId);
      if (isStale()) return;

      if (!deleted) {
        setErrorMessage(
          '本地浏览器禁止修改图片存储（可能处于无痕受限模式），照片未删除。'
        );
        return;
      }

      onAvatarChange(null);
      setPendingRawDataUrl(null);
      setPendingImage(null);
      setCanvasPreviewReady(false);
      resetCropControls();
    } catch {
      if (!isStale()) {
        setErrorMessage('删除证件照失败，请重试。');
      }
    } finally {
      if (!isStale()) {
        setIsDeleting(false);
      }
    }
  };

  const fallbackPreviewStyle: React.CSSProperties | undefined =
    previewCropRect && naturalWidth > 0 && naturalHeight > 0
      ? {
          position: 'absolute',
          maxWidth: 'none',
          width: `${(naturalWidth / previewCropRect.sw) * 100}%`,
          height: `${(naturalHeight / previewCropRect.sh) * 100}%`,
          left: `${-(previewCropRect.sx / previewCropRect.sw) * 100}%`,
          top: `${-(previewCropRect.sy / previewCropRect.sh) * 100}%`,
        }
      : undefined;

  const shapeRadiusClass = SHAPE_RADIUS_CLASS[avatarShape];

  return (
    <section
      aria-label="证件照设置"
      className="space-y-3 rounded-3xl border border-border-button-default bg-background-primary-default p-4"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="选择证件照文件"
        className="sr-only"
        onChange={handleFileChange}
      />

      <div className="flex flex-wrap items-center gap-4">
        <div
          className={cx(
            'relative flex h-[84px] w-[60px] shrink-0 items-center justify-center overflow-hidden border border-border-button-default bg-background-secondary-default',
            shapeRadiusClass
          )}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt="证件照预览"
              className={cx(
                'size-full object-cover transition-opacity duration-150',
                !showAvatar && 'opacity-40'
              )}
            />
          ) : (
            <RiUser3Line
              className="size-6 text-foreground-icon-tertiary"
              aria-hidden
            />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="space-y-0.5 text-start">
            <h3 className="text-body-medium text-text-primary">证件照</h3>
            <p className="text-caption-1-regular text-text-secondary">
              标准 1 寸 / 小 2 寸（25:35）居中裁剪，支持 JPG / PNG / WebP，最大 5MB。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiUpload2Line}
              onClick={handleOpenFilePicker}
            >
              {avatarUrl ? '更换照片' : '上传照片'}
            </Button>

            {avatarUrl && (
              <Button
                variant="ghost"
                size="small"
                leadingIcon={RiDeleteBinLine}
                disabled={isDeleting}
                onClick={handleDeleteAvatar}
              >
                删除照片
              </Button>
            )}
          </div>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-border-error-default bg-background-secondary-default px-3 py-2 text-caption-1-medium text-text-error-primary"
        >
          {errorMessage}
        </div>
      )}

      {pendingRawDataUrl && (
        <div className="space-y-3 rounded-2xl border border-separator-border bg-background-secondary-default p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-body-2-medium text-text-primary">
              证件照裁剪（25:35）
            </span>
            <Button
              variant="ghost"
              size="xs"
              leadingIcon={RiRefreshLine}
              onClick={resetCropControls}
            >
              重置
            </Button>
          </div>

          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <div
              className={cx(
                'relative h-[140px] w-[100px] shrink-0 overflow-hidden border border-border-button-default bg-background-primary-default',
                shapeRadiusClass
              )}
            >
              <canvas
                ref={previewCanvasRef}
                width={DEFAULT_PORTRAIT_WIDTH}
                height={DEFAULT_PORTRAIT_HEIGHT}
                role="img"
                aria-label="待裁剪证件照"
                className={cx(
                  'size-full select-none',
                  canvasPreviewReady ? 'block' : 'hidden'
                )}
              />
              {!canvasPreviewReady && (
                <img
                  src={pendingRawDataUrl}
                  alt="待裁剪证件照"
                  className={cx(
                    'select-none',
                    fallbackPreviewStyle ? 'block' : 'size-full object-cover'
                  )}
                  style={fallbackPreviewStyle}
                />
              )}
            </div>

            <div className="w-full min-w-0 flex-1 space-y-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-caption-1-medium text-text-secondary">
                  <span>缩放比例</span>
                  <span className="text-text-primary">{zoom.toFixed(2)}x</span>
                </div>
                <Slider
                  aria-label="缩放比例"
                  thumbLabel="缩放比例"
                  showTooltip={false}
                  minValue={MIN_ZOOM}
                  maxValue={MAX_ZOOM}
                  step={0.05}
                  value={zoom}
                  onChange={setZoom}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-caption-1-medium text-text-secondary">
                  <span>左右微调</span>
                  <span className="text-text-primary">
                    {canPanX ? `${offsetX}%` : '放大后可微调'}
                  </span>
                </div>
                <Slider
                  aria-label="左右微调"
                  thumbLabel="左右微调"
                  showTooltip={false}
                  isDisabled={!canPanX}
                  minValue={-100}
                  maxValue={100}
                  step={1}
                  value={canPanX ? offsetX : 0}
                  onChange={setOffsetX}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-caption-1-medium text-text-secondary">
                  <span>上下微调</span>
                  <span className="text-text-primary">
                    {canPanY ? `${offsetY}%` : '放大后可微调'}
                  </span>
                </div>
                <Slider
                  aria-label="上下微调"
                  thumbLabel="上下微调"
                  showTooltip={false}
                  isDisabled={!canPanY}
                  minValue={-100}
                  maxValue={100}
                  step={1}
                  value={canPanY ? offsetY : 0}
                  onChange={setOffsetY}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-separator-border pt-2.5">
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiCloseLine}
              disabled={isApplying}
              onClick={handleCancelCrop}
            >
              取消
            </Button>
            <Button
              variant="primary"
              size="small"
              leadingIcon={RiCheckLine}
              disabled={isApplying}
              onClick={handleConfirmCrop}
            >
              确认裁剪并应用
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator-border pt-3">
        <Switch
          size="sm"
          isSelected={showAvatar}
          onChange={onShowAvatarChange}
        >
          简历中显示
        </Switch>

        <SegmentedControl
          aria-label="证件照样式"
          selectedKeys={[avatarShape]}
          onSelectionChange={(keys) => {
            const first = Array.from(keys)[0];
            if (first === 'rounded' || first === 'circle' || first === 'square') {
              onAvatarShapeChange(first);
            }
          }}
        >
          <SegmentedControlItem
            id="rounded"
            className="px-2.5 py-1 text-caption-1-medium"
          >
            圆角
          </SegmentedControlItem>
          <SegmentedControlItem
            id="circle"
            className="px-2.5 py-1 text-caption-1-medium"
          >
            圆形
          </SegmentedControlItem>
          <SegmentedControlItem
            id="square"
            className="px-2.5 py-1 text-caption-1-medium"
          >
            方形
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
    </section>
  );
};
