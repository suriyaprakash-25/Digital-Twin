import React, { useRef } from 'react';
import { Paperclip, X } from 'lucide-react';
import { compressImageFile, formatFileSize, MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from '../../../utils/imageCompression';

const ImageUploader = ({ onImageSelect, selectedImage, onClear, onError }) => {
  const fileInputRef = useRef(null);

  const handleFileChange = async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    const prepared = await compressImageFile(file);
    if (prepared.size > MAX_UPLOAD_BYTES) {
      input.value = '';
      onError?.(`Image is too large (${formatFileSize(prepared.size)}). Max image size: ${MAX_UPLOAD_LABEL} — please resize it and try again.`);
      return;
    }
    onError?.('');
    const reader = new FileReader();
    reader.onloadend = () => {
      onImageSelect(reader.result); // Pass Base64 string
      input.value = '';
    };
    reader.readAsDataURL(prepared);
  };

  return (
    <div className="relative flex items-center justify-center">
      <input
        type="file"
        accept="image/*"
        ref={fileInputRef}
        onChange={handleFileChange}
        className="hidden"
      />
      
      {selectedImage ? (
        <div className="relative group">
          <img src={selectedImage} alt="Upload preview" className="w-8 h-8 rounded object-cover border border-slate-200 shadow-sm" />
          <button 
            type="button"
            onClick={onClear}
            aria-label="Remove attached image"
            className="absolute -top-1 -right-1 bg-red-500 text-white rounded-full p-0.5 shadow-sm opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => fileInputRef.current.click()}
          aria-label={`Attach an image (Max ${MAX_UPLOAD_LABEL})`}
          className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-full transition-colors flex-shrink-0"
          title={`Attach Image (Max ${MAX_UPLOAD_LABEL})`}
        >
          <Paperclip className="w-5 h-5" />
        </button>
      )}
    </div>
  );
};

export default ImageUploader;
