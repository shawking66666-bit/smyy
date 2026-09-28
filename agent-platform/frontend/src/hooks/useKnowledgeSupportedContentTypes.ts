import { useState } from 'react';

/**
 * The Java backend does not expose a "supported content types" endpoint, so
 * the document panel cannot pre-filter by extension. We therefore return an
 * empty allow-list, which the panel interprets as "accept everything" (the
 * server still rejects unsupported uploads). Kept as a stable hook so the
 * documents panel's contract stays unchanged.
 */
export function useKnowledgeSupportedContentTypes(): {
	mediaTypes: string[];
	extensions: string[];
	loading: boolean;
	error: Error | null;
} {
	const [loading] = useState(false);
	return { mediaTypes: [], extensions: [], loading, error: null };
}
