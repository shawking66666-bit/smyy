import { client } from './client';
import type {
	CreateCredentialRequest,
	CreateCredentialResponse,
	CredentialListResponse,
	CredentialView,
	CredentialSchemasResponse,
	UpdateCredentialRequest,
} from './types';

export const credentialApi = {
	list: () => client.get<CredentialListResponse>('/api/credentials'),

	schemas: () => client.get<CredentialSchemasResponse>('/api/credentials/schemas'),

	create: (body: CreateCredentialRequest) =>
		client.post<CreateCredentialResponse>('/api/credentials', body),

	update: (credentialId: string, body: UpdateCredentialRequest) =>
		client.patch<CredentialView>(`/api/credentials/${credentialId}`, body),

	delete: (credentialId: string) => client.delete(`/api/credentials/${credentialId}`),
};
