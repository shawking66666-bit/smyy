import { client } from './client';
import type { ListEmbeddingModelResponse, ListModelResponse, ListTTSModelResponse } from './types';

export const modelApi = {
	list: (provider: string) => client.get<ListModelResponse>('/api/models', { provider }),
};

export const ttsModelApi = {
	list: (provider: string) => client.get<ListTTSModelResponse>('/api/tts-models', { provider }),
};

export const embeddingModelApi = {
	list: (provider: string) =>
		client.get<ListEmbeddingModelResponse>('/api/embedding-models', { provider }),
};
