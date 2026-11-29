"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isValidImageMagicBytes = isValidImageMagicBytes;
/**
 * Validates image magic bytes (header signatures) to prevent malicious or non-image uploads.
 * Supported formats: JPEG (FF D8 FF), PNG (89 50 4E 47 0D 0A 1A 0A), WebP (RIFF....WEBP).
 */
function isValidImageMagicBytes(buffer) {
    if (!buffer || buffer.length < 3) {
        return { valid: false };
    }
    // 1. JPEG signature: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return { valid: true, format: 'jpeg' };
    }
    // 2. PNG signature: 89 50 4E 47 0D 0A 1A 0A
    if (buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a) {
        return { valid: true, format: 'png' };
    }
    // 3. WebP signature: RIFF [4 bytes size] WEBP
    // Byte 0-3: 52 49 46 46 ("RIFF")
    // Byte 8-11: 57 45 42 50 ("WEBP")
    if (buffer.length >= 12 &&
        buffer[0] === 0x52 &&
        buffer[1] === 0x49 &&
        buffer[2] === 0x46 &&
        buffer[3] === 0x46 &&
        buffer[8] === 0x57 &&
        buffer[9] === 0x45 &&
        buffer[10] === 0x42 &&
        buffer[11] === 0x50) {
        return { valid: true, format: 'webp' };
    }
    return { valid: false };
}
