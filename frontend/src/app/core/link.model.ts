export interface Link {
  id: number;
  url: string;
  shortCode: string;
  createdAt: string;
  updatedAt: string;
}

export interface LinkStats extends Link {
  accessCount: number;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
