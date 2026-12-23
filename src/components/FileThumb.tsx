import { useEffect, useState } from 'react';
import {
  File as FileIcon,
  FileArchive,
  FileCode2,
  FileText,
  Film,
  Music,
} from 'lucide-react';
import { getFileCategory } from '../utils/format.ts';

interface FileThumbProps {
  fileOrBlob?: File | Blob;
  name: string;
  mime: string;
}

export function FileThumb({ fileOrBlob, name, mime }: FileThumbProps) {
  const category = getFileCategory(mime, name);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    if (category !== 'image' || !fileOrBlob) {
      setThumbUrl(null);
      return;
    }
    const url = URL.createObjectURL(fileOrBlob);
    setThumbUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [category, fileOrBlob]);

  if (thumbUrl) {
    return (
      <div className="file-thumb image">
        <img src={thumbUrl} alt="" loading="lazy" />
      </div>
    );
  }

  const icon =
    category === 'video' ? (
      <Film size={16} />
    ) : category === 'audio' ? (
      <Music size={16} />
    ) : category === 'pdf' ? (
      <FileText size={16} />
    ) : category === 'text' ? (
      <FileCode2 size={16} />
    ) : category === 'archive' ? (
      <FileArchive size={16} />
    ) : (
      <FileIcon size={16} />
    );

  return <div className={`file-thumb cat-${category}`}>{icon}</div>;
}
