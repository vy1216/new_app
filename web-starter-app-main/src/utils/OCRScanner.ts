import Tesseract from 'tesseract.js';
import { PhotoCategory, PrivacyRiskLevel } from '../types/photo';

export class OCRScanner {
  /**
   * Scan an image for text using Tesseract.js
   */
  static async scanImage(file: File): Promise<string> {
    try {
      const result = await Tesseract.recognize(file, 'eng', {
        logger: m => console.log('OCR Progress:', m)
      });
      return result.data.text;
    } catch (error) {
      console.error('OCR scanning error:', error);
      return '';
    }
  }

  /**
   * Refine category based on OCR text
   */
  static refineCategory(currentCategory: PhotoCategory, text: string): PhotoCategory {
    const lowerText = text.toLowerCase();
    
    // Receipt indicators
    const receiptKeywords = ['total', 'amount', 'tax', 'receipt', 'invoice', 'order #', 'merchant', 'visa', 'mastercard', 'cash'];
    if (receiptKeywords.some(kw => lowerText.includes(kw))) {
      return PhotoCategory.Receipt;
    }

    // Document indicators
    const documentKeywords = ['passport', 'license', 'certificate', 'agreement', 'contract', 'official', 'statement', 'form'];
    if (documentKeywords.some(kw => lowerText.includes(kw))) {
      return PhotoCategory.Document;
    }

    // Note indicators
    const noteKeywords = ['chapter', 'lesson', 'summary', 'exercise', 'homework', 'notes'];
    if (noteKeywords.some(kw => lowerText.includes(kw)) && text.length > 100) {
      return PhotoCategory.Note;
    }

    return currentCategory;
  }

  /**
   * Detect sensitive information in OCR text
   */
  static detectPrivacyRisks(text: string): { level: PrivacyRiskLevel; elements: string[] } {
    const lowerText = text.toLowerCase();
    const elements: string[] = [];
    let level = PrivacyRiskLevel.Low;

    const highRiskPatterns = [
      { name: 'Credit Card', pattern: /\b(?:\d[ -]*?){13,16}\b/ },
      { name: 'SSN', pattern: /\b\d{3}-\d{2}-\d{4}\b/ },
      { name: 'Passport', pattern: /\b[A-Z0-9]{6,9}\b/i }, // Rough pattern
      { name: 'Account Number', pattern: /account\s*(?:number|#)?\s*:?\s*\b\d{8,12}\b/i }
    ];

    for (const { name, pattern } of highRiskPatterns) {
      if (pattern.test(text)) {
        elements.push(name);
        level = PrivacyRiskLevel.High;
      }
    }

    const mediumRiskKeywords = ['address', 'phone', 'email', 'confidential', 'private'];
    for (const keyword of mediumRiskKeywords) {
      if (lowerText.includes(keyword)) {
        elements.push(keyword);
        if (level !== PrivacyRiskLevel.High) level = PrivacyRiskLevel.Medium;
      }
    }

    return { level, elements };
  }
}
