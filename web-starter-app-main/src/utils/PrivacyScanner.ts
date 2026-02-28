/**
 * PrivacyScanner - Detect sensitive information in images
 * 
 * Uses on-device VLM to scan images for:
 * - ID cards, passports, driver's licenses
 * - Credit cards, bank information
 * - Personal documents with sensitive data
 * - Medical records
 */

import { VLMWorkerBridge } from '@runanywhere/web-llamacpp';
import { PrivacyRisk, PrivacyRiskLevel, PhotoCategory } from '../types/photo';

export class PrivacyScanner {
  private static PRIVACY_SCAN_PROMPT = `Analyze this image CAREFULLY for sensitive personal information that could pose SERIOUS privacy risks if shared publicly.

Respond with EXACTLY this format:
DETECTED: [List of specific sensitive items found, separated by commas, or "None"]
RISK: [HIGH, MEDIUM, or LOW]
REASON: [Brief explanation of why this risk level was chosen]

IMPORTANT: Only flag as HIGH RISK if you clearly see:
1. ID DOCUMENTS: Passports, driver's licenses, national ID cards with visible personal details
2. FINANCIAL: Credit/debit cards with visible numbers, bank statements with account numbers
3. MEDICAL: Prescriptions with patient names, medical records with diagnoses
4. PERSONAL DATA: Social security numbers, full addresses with names, signatures on legal documents

Flag as MEDIUM RISK if:
- Documents without clear personal identifiers
- Screenshots with partial account information
- Business documents with company names only

Flag as LOW RISK if:
- Regular photos, landscapes, objects
- Screenshots without sensitive data
- Generic receipts without personal information
- Notes without identifying details

BE CONSERVATIVE. When in doubt, default to LOW RISK.`;

  /**
   * Scan an image for privacy risks using on-device VLM
   */
  static async scanImage(
    imageData: Uint8Array,
    width: number,
    height: number,
    category: PhotoCategory
  ): Promise<PrivacyRisk> {
    try {
      if (!VLMWorkerBridge.shared.isModelLoaded) {
        return this.getFallbackRisk(category);
      }

      const result = await VLMWorkerBridge.shared.process(
        imageData,
        width,
        height,
        this.PRIVACY_SCAN_PROMPT,
        {
          maxTokens: 150,
          temperature: 0.1, // Even lower temperature for consistent privacy detection
        }
      );

      return this.parsePrivacyResponse(result.text, category);
    } catch (error) {
      console.error('Privacy scan error:', error);
      return this.getFallbackRisk(category);
    }
  }

  /**
   * Parse VLM privacy scan response with stricter validation
   */
  private static parsePrivacyResponse(response: string, category: PhotoCategory): PrivacyRisk {
    const lines = response.split('\n');
    let level = PrivacyRiskLevel.Low;
    let detectedElements: string[] = [];
    const reasons: string[] = [];

    for (const line of lines) {
      const upperLine = line.toUpperCase();
      if (upperLine.startsWith('DETECTED:')) {
        const detectedStr = line.substring('DETECTED:'.length).trim();
        if (detectedStr.toUpperCase() !== 'NONE') {
          detectedElements = detectedStr.split(',').map(s => s.trim());
        }
      } else if (upperLine.startsWith('RISK:')) {
        if (upperLine.includes('HIGH')) level = PrivacyRiskLevel.High;
        else if (upperLine.includes('MEDIUM')) level = PrivacyRiskLevel.Medium;
        else level = PrivacyRiskLevel.Low;
      } else if (upperLine.startsWith('REASON:')) {
        reasons.push(line.substring('REASON:'.length).trim());
      }
    }

    // Fallback if formatting was poor
    if (reasons.length === 0) {
      const text = response.toUpperCase();
      const riskKeywords = {
        'RISK: HIGH': PrivacyRiskLevel.High,
        'RISK: MEDIUM': PrivacyRiskLevel.Medium,
        'RISK: LOW': PrivacyRiskLevel.Low
      };
      
      for (const [key, val] of Object.entries(riskKeywords)) {
        if (text.includes(key)) {
          level = val;
          break;
        }
      }
      reasons.push(response.trim());
    }

    // CRITICAL: Double check HIGH risk
    if (level === PrivacyRiskLevel.High) {
      const highRiskKeywords = [
        'PASSPORT', 'DRIVER LICENSE', 'DRIVERS LICENSE', 'NATIONAL ID',
        'CREDIT CARD', 'DEBIT CARD', 'SOCIAL SECURITY', 'SSN',
        'MEDICAL RECORD', 'PRESCRIPTION', 'BANK ACCOUNT', 'ACCOUNT NUMBER'
      ];
      
      const text = response.toUpperCase();
      const hasEvidence = highRiskKeywords.some(keyword => text.includes(keyword));
      
      if (!hasEvidence && detectedElements.length === 0) {
        level = PrivacyRiskLevel.Medium;
        reasons.push('Risk downgraded: No clear high-risk evidence found in response.');
      }
    }

    return {
      level,
      reasons: reasons.length > 0 ? reasons : ['No specific privacy risks detected'],
      detectedElements: Array.from(new Set(detectedElements)),
    };
  }

  /**
   * Provide fallback privacy risk assessment based on category
   * Conservative approach - default to LOW unless strong evidence
   */
  private static getFallbackRisk(category: PhotoCategory): PrivacyRisk {
    switch (category) {
      case PhotoCategory.Document:
        return {
          level: PrivacyRiskLevel.Low,
          reasons: ['Document type detected - manual review recommended for sensitive content'],
          detectedElements: [],
        };
      
      case PhotoCategory.Receipt:
        return {
          level: PrivacyRiskLevel.Low,
          reasons: ['Receipt detected - typically contains limited personal information'],
          detectedElements: [],
        };
      
      case PhotoCategory.Screenshot:
        return {
          level: PrivacyRiskLevel.Low,
          reasons: ['Screenshot detected - review if it contains account or personal information'],
          detectedElements: [],
        };
      
      case PhotoCategory.Note:
        return {
          level: PrivacyRiskLevel.Low,
          reasons: ['Note or text content detected - generally safe unless containing sensitive info'],
          detectedElements: [],
        };
      
      case PhotoCategory.PersonalPhoto:
        return {
          level: PrivacyRiskLevel.Low,
          reasons: ['Personal photo - no obvious sensitive content detected'],
          detectedElements: [],
        };
      
      default:
        return {
          level: PrivacyRiskLevel.Low,
          reasons: ['No specific privacy risks identified'],
          detectedElements: [],
        };
    }
  }

  /**
   * Get privacy level color for UI display
   */
  static getRiskLevelColor(level: PrivacyRiskLevel): string {
    switch (level) {
      case PrivacyRiskLevel.High:
        return '#ef4444'; // Red
      case PrivacyRiskLevel.Medium:
        return '#f59e0b'; // Amber
      case PrivacyRiskLevel.Low:
        return '#10b981'; // Green
      default:
        return '#6b7280'; // Gray
    }
  }

  /**
   * Get privacy level icon
   */
  static getRiskLevelIcon(level: PrivacyRiskLevel): string {
    switch (level) {
      case PrivacyRiskLevel.High:
        return '🔴';
      case PrivacyRiskLevel.Medium:
        return '🟡';
      case PrivacyRiskLevel.Low:
        return '🟢';
      default:
        return '⚪';
    }
  }
}
