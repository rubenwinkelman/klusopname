export type InspectionStatus = 'nieuw' | 'bekeken' | 'offerte_verstuurd';
export type CheckpointStatus = 'pending' | 'completed' | 'skipped';

export interface CheckpointDTO {
  id: string;
  stepKey: string;
  stepOrder: number;
  title: string;
  status: CheckpointStatus;
  photoUrl: string | null;
  aiNote: string | null;
  manualOverride: boolean;
  updatedAt: string;
}

export interface InspectionPublicDTO {
  id: string;
  token: string;
  customerName: string;
  address: string;
  jobType: string;
  status: InspectionStatus;
  completedAt: string | null;
  hasVideo: boolean;
  checkpoints: CheckpointDTO[];
}

export interface InspectionAdminDTO extends InspectionPublicDTO {
  aiChecksUsed: number;
  summary: string | null;
  videoUrl: string | null;
  videoMime: string | null;
  createdAt: string;
}

export interface FrameCheckResponse {
  passed: boolean;
  feedback: string;
  observation: string;
  aiChecksUsed: number;
  aiChecksRemaining: number;
  fallbackSuggested: boolean;
}
