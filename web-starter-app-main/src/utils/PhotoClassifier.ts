/**
 * PhotoClassifier - On-device image classification using VLM
 * 
 * Uses RunAnywhere VLM to classify images into categories:
 * - Documents / Receipts
 * - Screenshots
 * - Notes / Text images
 * - Personal photos
 */

import { VLMWorkerBridge } from '@runanywhere/web-llamacpp';
import { PhotoCategory, PhotoClassification } from '../types/photo';

export class PhotoClassifier {
  private static CLASSIFICATION_PROMPT = `Analyze the provided image and classify it into EXACTLY ONE of these categories:
- DOCUMENT: Official documents, forms, certificates, contracts, legal papers.
- RECEIPT: Store receipts, bills, invoices, payment confirmations.
- SCREENSHOT: Screenshots from phones, computers, or apps.
- NOTE: Handwritten or typed notes, text-heavy images, study materials.
- PERSONAL_PHOTO: Personal photographs, selfies, nature, events, people.

Respond using this EXACT format:
CATEGORY: [CATEGORY_NAME]
EXPLANATION: [A clear, concise 1-2 sentence explanation of why this category was chosen based on visual evidence like text, layout, objects, or UI elements.]

Important: If the image contains a credit card, classify it as DOCUMENT and note the presence of sensitive financial information in the explanation. If it's a digital screen capture, classify it as SCREENSHOT.`;

  /**
   * Classify a single image using on-device VLM
   */
  static async classifyImage(
    imageData: Uint8Array,
    width: number,
    height: number
  ): Promise<PhotoClassification> {
    try {
      if (!VLMWorkerBridge.shared.isModelLoaded) {
        throw new Error('VLM model not loaded. Please load a VLM model first.');
      }

      // Process image with VLM
      const result = await VLMWorkerBridge.shared.process(
        imageData,
        width,
        height,
        this.CLASSIFICATION_PROMPT,
        {
          maxTokens: 200, // Increased for better explanation
          temperature: 0.1,
          topP: 0.9,
        }
      );

      console.log('VLM Classification Raw Response:', result.text);

      // Parse the response
      return this.parseClassificationResponse(result.text);
    } catch (error) {
      console.error('Classification error:', error);
      return {
        category: PhotoCategory.Unknown,
        confidence: 0,
        explanation: 'Failed to classify image: ' + (error as Error).message,
      };
    }
  }

  /**
   * Parse VLM response into structured classification
   */
  private static parseClassificationResponse(response: string): PhotoClassification {
    const lines = response.split('\n');
    let detectedCategory = PhotoCategory.Unknown;
    let explanation = '';

    const categoryMap: Record<string, PhotoCategory> = {
      'DOCUMENT': PhotoCategory.Document,
      'RECEIPT': PhotoCategory.Receipt,
      'SCREENSHOT': PhotoCategory.Screenshot,
      'NOTE': PhotoCategory.Note,
      'PERSONAL_PHOTO': PhotoCategory.PersonalPhoto,
    };

    // Clean response of any "I cannot answer" or similar refusals
    if (response.toLowerCase().includes('i will not answer') || 
        response.toLowerCase().includes('i cannot process') ||
        response.toLowerCase().includes('sorry')) {
      // If VLM refuses, try to find a category anyway from any keywords it might have leaked
      const text = response.toUpperCase();
      for (const [keyword, category] of Object.entries(categoryMap)) {
        if (text.includes(keyword)) {
          detectedCategory = category;
          break;
        }
      }
      explanation = "VLM refused direct classification, but context suggests: " + response.trim();
    } else {
      for (const line of lines) {
        const upperLine = line.toUpperCase().trim();
        if (upperLine.startsWith('CATEGORY:')) {
          const catStr = upperLine.replace('CATEGORY:', '').trim();
          for (const [key, value] of Object.entries(categoryMap)) {
            if (catStr.includes(key)) {
              detectedCategory = value;
              break;
            }
          }
        } else if (upperLine.startsWith('EXPLANATION:')) {
          explanation = line.substring(line.toUpperCase().indexOf('EXPLANATION:') + 'EXPLANATION:'.length).trim();
        }
      }

      // Secondary fallback if CATEGORY: tag was missed
      if (detectedCategory === PhotoCategory.Unknown) {
        const text = response.toUpperCase();
        for (const [keyword, category] of Object.entries(categoryMap)) {
          if (text.includes(keyword)) {
            detectedCategory = category;
            break;
          }
        }
      }

      if (!explanation) {
        explanation = response.trim();
      }
    }

    // Heuristic: If it looks like a credit card (from explanation) but category is unknown, mark as DOCUMENT
    if (detectedCategory === PhotoCategory.Unknown && 
       (explanation.toLowerCase().includes('credit card') || explanation.toLowerCase().includes('card'))) {
      detectedCategory = PhotoCategory.Document;
    }

    const confidence = detectedCategory !== PhotoCategory.Unknown ? 0.9 : 0.1;

    return {
      category: detectedCategory,
      confidence,
      explanation,
    };
  }

  /**
   * Convert image file to RGB pixel array for VLM processing
   */
  static async imageToRGB(file: File): Promise<{
    rgbPixels: Uint8Array;
    width: number;
    height: number;
  }> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);

      img.onload = () => {
        // Scale down large images for faster processing
        const maxDimension = 512;
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          const scale = maxDimension / Math.max(width, height);
          width = Math.floor(width * scale);
          height = Math.floor(height * scale);
        }

        // Draw to canvas and extract RGB data
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0, width, height);

        const imageData = ctx.getImageData(0, 0, width, height);
        const rgbPixels = new Uint8Array(width * height * 3);

        // Convert RGBA to RGB
        for (let i = 0; i < imageData.data.length / 4; i++) {
          rgbPixels[i * 3] = imageData.data[i * 4];
          rgbPixels[i * 3 + 1] = imageData.data[i * 4 + 1];
          rgbPixels[i * 3 + 2] = imageData.data[i * 4 + 2];
        }

        URL.revokeObjectURL(url);
        resolve({ rgbPixels, width, height });
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to load image'));
      };

      img.src = url;
    });
  }
}
