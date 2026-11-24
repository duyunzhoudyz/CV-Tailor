import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, createEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  REORDER_MIME,
  moveArrayItem,
  reorderArray,
  useDragReorder,
} from '@/utils/listReorder';
import {
  AvatarUploadCard,
  MAX_AVATAR_FILE_BYTES,
  computePortraitCropRect,
  cropImageToPortraitDataUrl,
  validateAvatarFile,
} from '@/components/editor/AvatarUploadCard';
import * as storageRepository from '@/core/storageRepository';

function DragReorderHarness({
  initialItems,
  onReorderSpy,
}: {
  initialItems: string[];
  onReorderSpy: (next: string[]) => void;
}) {
  const [items, setItems] = useState(initialItems);
  const { dragIndex, overIndex, getItemDragProps } = useDragReorder(
    items,
    (next) => {
      setItems(next);
      onReorderSpy(next);
    }
  );

  return (
    <div>
      <div data-testid="drag-state">{`${dragIndex ?? 'none'}:${overIndex ?? 'none'}`}</div>
      <ul>
        {items.map((item, idx) => (
          <li
            key={item}
            tabIndex={0}
            data-testid={`drag-item-${idx}`}
            {...getItemDragProps(idx)}
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

describe('P1-A2 listReorder utilities & useDragReorder hook', () => {
  it('reorders arrays immutably forward, backward, and guards out-of-bounds / same-index moves', () => {
    const source = ['A', 'B', 'C', 'D'];

    expect(reorderArray(source, 0, 2)).toEqual(['B', 'C', 'A', 'D']);
    expect(reorderArray(source, 3, 1)).toEqual(['A', 'D', 'B', 'C']);
    expect(source).toEqual(['A', 'B', 'C', 'D']);

    // Same index & out-of-bounds return an intact copy without dropping items
    expect(reorderArray(source, 1, 1)).toEqual(['A', 'B', 'C', 'D']);
    expect(reorderArray(source, -1, 2)).toEqual(['A', 'B', 'C', 'D']);
    expect(reorderArray(source, 0, 99)).toEqual(['A', 'B', 'C', 'D']);
    expect(reorderArray(source, 1.5, 2)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('moves items by direction and respects start/end boundaries', () => {
    const source = ['一', '二', '三'];

    expect(moveArrayItem(source, 0, -1)).toEqual(['一', '二', '三']);
    expect(moveArrayItem(source, 2, 1)).toEqual(['一', '二', '三']);
    expect(moveArrayItem(source, 0, 1)).toEqual(['二', '一', '三']);
    expect(moveArrayItem(source, 2, -1)).toEqual(['一', '三', '二']);
  });

  it('supports dragStart -> dragOver -> drop reorder and skips no-op same-index drop', () => {
    const onReorderSpy = vi.fn();
    render(
      <DragReorderHarness
        initialItems={['项目A', '项目B', '项目C']}
        onReorderSpy={onReorderSpy}
      />
    );

    const item0 = screen.getByTestId('drag-item-0');
    const item2 = screen.getByTestId('drag-item-2');

    // Drag index 0 onto index 2
    fireEvent.dragStart(item0);
    fireEvent.dragOver(item2);
    expect(screen.getByTestId('drag-state')).toHaveTextContent('0:2');
    fireEvent.drop(item2);

    expect(onReorderSpy).toHaveBeenCalledTimes(1);
    expect(onReorderSpy).toHaveBeenLastCalledWith(['项目B', '项目C', '项目A']);
    expect(screen.getByTestId('drag-state')).toHaveTextContent('none:none');

    // Dropping onto the same slot must NOT invoke onReorder
    const updatedItem1 = screen.getByTestId('drag-item-1');
    fireEvent.dragStart(updatedItem1);
    fireEvent.dragOver(updatedItem1);
    fireEvent.drop(updatedItem1);
    expect(onReorderSpy).toHaveBeenCalledTimes(1);
  });

  it('supports accessible keyboard reorder with Alt+ArrowDown and Alt+ArrowUp', () => {
    const onReorderSpy = vi.fn();
    render(
      <DragReorderHarness
        initialItems={['经历1', '经历2', '经历3']}
        onReorderSpy={onReorderSpy}
      />
    );

    // Top item Alt+ArrowUp is a boundary no-op
    fireEvent.keyDown(screen.getByTestId('drag-item-0'), {
      key: 'ArrowUp',
      altKey: true,
    });
    expect(onReorderSpy).not.toHaveBeenCalled();

    // Move first item down
    fireEvent.keyDown(screen.getByTestId('drag-item-0'), {
      key: 'ArrowDown',
      altKey: true,
    });
    expect(onReorderSpy).toHaveBeenCalledTimes(1);
    expect(onReorderSpy).toHaveBeenLastCalledWith(['经历2', '经历1', '经历3']);

    // Move last item up
    fireEvent.keyDown(screen.getByTestId('drag-item-2'), {
      key: 'ArrowUp',
      altKey: true,
    });
    expect(onReorderSpy).toHaveBeenCalledTimes(2);
    expect(onReorderSpy).toHaveBeenLastCalledWith(['经历2', '经历3', '经历1']);

    // Bottom item Alt+ArrowDown is a boundary no-op
    fireEvent.keyDown(screen.getByTestId('drag-item-2'), {
      key: 'ArrowDown',
      altKey: true,
    });
    expect(onReorderSpy).toHaveBeenCalledTimes(2);
  });

  it('ignores plain-text drags (e.g. text/plain "0") without calling preventDefault or onReorder', () => {
    const onReorderSpy = vi.fn();
    render(
      <DragReorderHarness
        initialItems={['经历A', '经历B', '经历C']}
        onReorderSpy={onReorderSpy}
      />
    );

    const targetItem = screen.getByTestId('drag-item-2');
    const plainTextTransfer = {
      types: ['text/plain'],
      getData: (mime: string) => (mime === 'text/plain' ? '0' : ''),
    };

    const dragEnterEvent = createEvent.dragEnter(targetItem);
    Object.defineProperty(dragEnterEvent, 'dataTransfer', { value: plainTextTransfer });
    fireEvent(targetItem, dragEnterEvent);
    expect(dragEnterEvent.defaultPrevented).toBe(false);

    const dragOverEvent = createEvent.dragOver(targetItem);
    Object.defineProperty(dragOverEvent, 'dataTransfer', { value: plainTextTransfer });
    fireEvent(targetItem, dragOverEvent);
    expect(dragOverEvent.defaultPrevented).toBe(false);

    const dropEvent = createEvent.drop(targetItem);
    Object.defineProperty(dropEvent, 'dataTransfer', { value: plainTextTransfer });
    fireEvent(targetItem, dropEvent);
    expect(dropEvent.defaultPrevented).toBe(false);

    expect(onReorderSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('drag-state')).toHaveTextContent('none:none');
  });

  it('rejects cross-list reorder drops whose instanceId does not match this hook instance', () => {
    const onReorderSpy = vi.fn();
    render(
      <DragReorderHarness
        initialItems={['模块A', '模块B', '模块C']}
        onReorderSpy={onReorderSpy}
      />
    );

    const targetItem = screen.getByTestId('drag-item-2');
    const foreignTransfer = {
      types: [REORDER_MIME],
      getData: (mime: string) =>
        mime === REORDER_MIME
          ? JSON.stringify({ instanceId: 'foreign-list-instance', index: 0 })
          : '',
    };

    const dropEvent = createEvent.drop(targetItem);
    Object.defineProperty(dropEvent, 'dataTransfer', { value: foreignTransfer });
    fireEvent(targetItem, dropEvent);

    expect(onReorderSpy).not.toHaveBeenCalled();
  });
});

describe('P1-A2 AvatarUploadCard component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('validates allowed MIME types and 5MB file size limit', () => {
    const gifFile = new File(['gif'], 'bad.gif', { type: 'image/gif' });
    expect(validateAvatarFile(gifFile)).toContain('仅支持 JPG、PNG 或 WebP');

    const hugeFile = new File(['x'], 'huge.jpg', { type: 'image/jpeg' });
    Object.defineProperty(hugeFile, 'size', { value: MAX_AVATAR_FILE_BYTES + 1 });
    expect(validateAvatarFile(hugeFile)).toContain('5MB');

    const validFile = new File(['ok'], 'portrait.webp', { type: 'image/webp' });
    expect(validateAvatarFile(validFile)).toBeNull();
  });

  it('shows clear Chinese error messages on invalid format or oversized file without crashing', async () => {
    const onAvatarChange = vi.fn();
    render(
      <AvatarUploadCard
        docId="doc-test-1"
        avatarUrl={null}
        showAvatar={true}
        avatarShape="rounded"
        onAvatarChange={onAvatarChange}
        onShowAvatarChange={vi.fn()}
        onAvatarShapeChange={vi.fn()}
      />
    );

    const fileInput = screen.getByLabelText('选择证件照文件') as HTMLInputElement;

    // Unsupported MIME type
    const badFile = new File(['%PDF-1.4'], 'resume.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('仅支持 JPG、PNG 或 WebP');
    expect(onAvatarChange).not.toHaveBeenCalled();

    // Oversized valid MIME type (> 5MB)
    const bigJpg = new File(['img'], 'big.jpg', { type: 'image/jpeg' });
    Object.defineProperty(bigJpg, 'size', { value: MAX_AVATAR_FILE_BYTES + 1024 });
    fireEvent.change(fileInput, { target: { files: [bigJpg] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('5MB');
    expect(onAvatarChange).not.toHaveBeenCalled();
  });

  it('toggles visibility switch, switches avatar shape segments, and deletes avatar via IndexedDB helper', async () => {
    const user = userEvent.setup();
    const deleteSpy = vi
      .spyOn(storageRepository, 'deleteAvatarBlob')
      .mockResolvedValue(true);
    const onAvatarChange = vi.fn();
    const onShowAvatarChange = vi.fn();
    const onAvatarShapeChange = vi.fn();

    render(
      <AvatarUploadCard
        docId="doc-avatar-2"
        avatarUrl="data:image/jpeg;base64,ZmFrZQ=="
        showAvatar={true}
        avatarShape="rounded"
        onAvatarChange={onAvatarChange}
        onShowAvatarChange={onShowAvatarChange}
        onAvatarShapeChange={onAvatarShapeChange}
      />
    );

    expect(screen.getByAltText('证件照预览')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '更换照片' })).toBeInTheDocument();

    // Toggle "简历中显示" Switch
    const showSwitch = screen.getByRole('switch', { name: '简历中显示' });
    await user.click(showSwitch);
    expect(onShowAvatarChange).toHaveBeenCalledWith(false);

    // Switch shape segmented control to 圆形 and 方形
    await user.click(screen.getByRole('radio', { name: '圆形' }));
    expect(onAvatarShapeChange).toHaveBeenCalledWith('circle');

    await user.click(screen.getByRole('radio', { name: '方形' }));
    expect(onAvatarShapeChange).toHaveBeenCalledWith('square');

    // Delete avatar
    await user.click(screen.getByRole('button', { name: '删除照片' }));
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('doc-avatar-2');
      expect(onAvatarChange).toHaveBeenCalledWith(null);
    });
  });

  it('opens crop panel on valid image upload and safely falls back to FileReader DataURL in jsdom', async () => {
    const user = userEvent.setup();
    const saveSpy = vi
      .spyOn(storageRepository, 'saveAvatarBlob')
      .mockResolvedValue(true);
    const onAvatarChange = vi.fn();

    render(
      <AvatarUploadCard
        docId="doc-avatar-3"
        avatarUrl={null}
        showAvatar={true}
        avatarShape="rounded"
        onAvatarChange={onAvatarChange}
        onShowAvatarChange={vi.fn()}
        onAvatarShapeChange={vi.fn()}
      />
    );

    const fileInput = screen.getByLabelText('选择证件照文件') as HTMLInputElement;
    const validPng = new File([new Uint8Array([137, 80, 78, 71])], 'id-photo.png', {
      type: 'image/png',
    });
    fireEvent.change(fileInput, { target: { files: [validPng] } });

    const confirmBtn = await screen.findByRole('button', { name: '确认裁剪并应用' });
    expect(screen.getByAltText('待裁剪证件照')).toBeInTheDocument();

    await user.click(confirmBtn);

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy.mock.calls[0][0]).toBe('doc-avatar-3');
      expect(String(saveSpy.mock.calls[0][1])).toMatch(/^data:image\/png;base64,/);
      expect(onAvatarChange).toHaveBeenCalledWith(saveSpy.mock.calls[0][1]);
    });
  });

  it('crops portrait via canvas when 2d context is available', () => {
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({
        fillStyle: '',
        fillRect,
        drawImage,
      })),
      toDataURL: vi.fn(() => 'data:image/jpeg;base64,Y3JvcHBlZA=='),
    } as unknown as HTMLCanvasElement;

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'canvas') return fakeCanvas;
      return origCreateElement(tagName);
    });

    const fakeImg = { width: 1000, height: 1000 } as unknown as HTMLImageElement;
    const result = cropImageToPortraitDataUrl(fakeImg, {
      zoom: 1.5,
      offsetX: 20,
      offsetY: -10,
    });

    expect(result).toBe('data:image/jpeg;base64,Y3JvcHBlZA==');
    expect(fakeCanvas.width).toBe(250);
    expect(fakeCanvas.height).toBe(350);
    expect(fillRect).toHaveBeenCalledWith(0, 0, 250, 350);
    expect(drawImage).toHaveBeenCalledTimes(1);
  });

  it('clamps computePortraitCropRect strictly inside image bounds for 25:35 and arbitrary ratios', () => {
    const exactWidth = 500;
    const exactHeight = 700;
    for (const offsetX of [-100, -50, 0, 50, 100]) {
      for (const offsetY of [-100, -50, 0, 50, 100]) {
        const rect = computePortraitCropRect(exactWidth, exactHeight, {
          zoom: 1,
          offsetX,
          offsetY,
        });
        expect(rect.sx).toBe(0);
        expect(rect.sy).toBe(0);
        expect(rect.sw).toBe(exactWidth);
        expect(rect.sh).toBe(exactHeight);
        expect(rect.sx + rect.sw).toBeLessThanOrEqual(exactWidth);
        expect(rect.sy + rect.sh).toBeLessThanOrEqual(exactHeight);
      }
    }

    const cases: Array<[number, number]> = [
      [1200, 600],
      [400, 1200],
      [1000, 1000],
    ];
    for (const [imgW, imgH] of cases) {
      for (const zoom of [1, 1.5, 2.5]) {
        for (const offsetX of [-200, -100, 0, 100, 200]) {
          for (const offsetY of [-200, -100, 0, 100, 200]) {
            const rect = computePortraitCropRect(imgW, imgH, {
              zoom,
              offsetX,
              offsetY,
            });
            expect(rect.sx).toBeGreaterThanOrEqual(0);
            expect(rect.sy).toBeGreaterThanOrEqual(0);
            expect(rect.sw).toBeGreaterThan(0);
            expect(rect.sh).toBeGreaterThan(0);
            expect(rect.sx + rect.sw).toBeLessThanOrEqual(imgW);
            expect(rect.sy + rect.sh).toBeLessThanOrEqual(imgH);
            expect(rect.sw / rect.sh).toBeCloseTo(25 / 35, 5);
          }
        }
      }
    }
  });

  it('shows error alert and refuses to invoke onAvatarChange when saveAvatarBlob or deleteAvatarBlob returns false', async () => {
    const user = userEvent.setup();
    vi.spyOn(storageRepository, 'saveAvatarBlob').mockResolvedValue(false);
    vi.spyOn(storageRepository, 'deleteAvatarBlob').mockResolvedValue(false);
    const onAvatarChange = vi.fn();

    render(
      <AvatarUploadCard
        docId="doc-idb-blocked"
        avatarUrl="data:image/jpeg;base64,ZXhpc3Rpbmc="
        showAvatar={true}
        avatarShape="rounded"
        onAvatarChange={onAvatarChange}
        onShowAvatarChange={vi.fn()}
        onAvatarShapeChange={vi.fn()}
      />
    );

    const fileInput = screen.getByLabelText('选择证件照文件') as HTMLInputElement;
    const validPng = new File([new Uint8Array([137, 80, 78, 71])], 'blocked.png', {
      type: 'image/png',
    });
    fireEvent.change(fileInput, { target: { files: [validPng] } });

    const confirmBtn = await screen.findByRole('button', { name: '确认裁剪并应用' });
    await user.click(confirmBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent('照片未保存');
    expect(onAvatarChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '删除照片' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('照片未删除');
    expect(onAvatarChange).not.toHaveBeenCalled();
  });

  it('drops stale saveAvatarBlob completion when docId switches while saving', async () => {
    const user = userEvent.setup();
    let resolveSave!: (ok: boolean) => void;
    const savePromise = new Promise<boolean>((resolve) => {
      resolveSave = resolve;
    });
    const saveSpy = vi
      .spyOn(storageRepository, 'saveAvatarBlob')
      .mockReturnValue(savePromise);
    const onAvatarChange = vi.fn();

    const { rerender } = render(
      <AvatarUploadCard
        docId="doc-1"
        avatarUrl={null}
        showAvatar={true}
        avatarShape="rounded"
        onAvatarChange={onAvatarChange}
        onShowAvatarChange={vi.fn()}
        onAvatarShapeChange={vi.fn()}
      />
    );

    const fileInput = screen.getByLabelText('选择证件照文件') as HTMLInputElement;
    const validPng = new File([new Uint8Array([137, 80, 78, 71])], 'doc1.png', {
      type: 'image/png',
    });
    fireEvent.change(fileInput, { target: { files: [validPng] } });

    const confirmBtn = await screen.findByRole('button', { name: '确认裁剪并应用' });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy.mock.calls[0][0]).toBe('doc-1');
    });

    // Switch active document while IndexedDB write for doc-1 is still pending
    rerender(
      <AvatarUploadCard
        docId="doc-2"
        avatarUrl={null}
        showAvatar={true}
        avatarShape="rounded"
        onAvatarChange={onAvatarChange}
        onShowAvatarChange={vi.fn()}
        onAvatarShapeChange={vi.fn()}
      />
    );

    resolveSave(true);
    await Promise.resolve();
    await Promise.resolve();

    expect(onAvatarChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '确认裁剪并应用' })).not.toBeInTheDocument();
  });
});
