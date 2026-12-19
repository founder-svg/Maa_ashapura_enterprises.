import type { GstProfile } from '../types';

/**
 * GST profiles preloaded from the registration certificate (GST REG-06)
 * issued 24/11/2026. Users can select one of these or enter GST details
 * manually in Settings; profiles are synced to all devices via lpg_crm_sync.
 */
export const DEFAULT_GST_PROFILES = [
  {
    id: 'gst-primary-maa-ashapura',
    label: 'MAA ASHAPURA ENTERPRISE — Primary (Gujarat)',
    gstin: '24BBEPT3651G2ZN',
    legalName: 'THACKER LAVKUMAR MAHESHBHAI',
    tradeName: 'MAA ASHAPURA ENTERPRISE',
    constitution: 'Proprietorship',
    addressLine1: 'Ground Floor, Shop No 33, Karmadhara Society',
    addressLine2: 'Near Bhuj Bhachau Highway, Anjar',
    city: 'Anjar',
    district: 'Kachchh',
    state: 'Gujarat',
    stateCode: '24',
    pinCode: '370110',
    registrationType: 'Regular',
    validityFrom: '2026-11-24',
    validityTo: '',
    issueDate: '2026-11-24',
    certificateUrl: './gst-certificate.pdf',
    isDefault: true,
    updatedAt: '2026-11-24T00:00:00.000Z'
  }
] as GstProfile[];

export type { GstProfile };
