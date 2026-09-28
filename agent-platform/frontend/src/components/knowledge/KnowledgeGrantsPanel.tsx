import { Plus, Trash2, User, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';

import type { GrantPrincipalType, KnowledgeBasePermission } from '@/api';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import { useKnowledgeGrants } from '@/hooks/useKnowledgeGrants';
import { useTranslation } from '@/i18n/useI18n.ts';

interface Props {
	knowledgeBaseId: string;
	/** Whether the current viewer may add/remove grants (owner / admin). */
	canManage: boolean;
}

export function KnowledgeGrantsPanel({ knowledgeBaseId, canManage }: Props) {
	const { t } = useTranslation();
	const { grants, groups, error, createGrant, deleteGrant } =
		useKnowledgeGrants(knowledgeBaseId);

	const [adding, setAdding] = useState(false);
	const [principalType, setPrincipalType] = useState<GrantPrincipalType>('GROUP');
	const [groupId, setGroupId] = useState('');
	const [userId, setUserId] = useState('');
	const [permission, setPermission] = useState<KnowledgeBasePermission>('READ');
	const [submitError, setSubmitError] = useState<string | null>(null);

	const resetForm = () => {
		setPrincipalType('GROUP');
		setGroupId('');
		setUserId('');
		setPermission('READ');
		setSubmitError(null);
	};

	const handleAdd = async () => {
		setSubmitError(null);
		const principalId =
			principalType === 'GROUP' ? groupId.trim() : userId.trim();
		if (!principalId) {
			setSubmitError('knowledge.grants.errors.selectPrincipal');
			return;
		}
		try {
			await createGrant({ principalType, principalId, permission });
			resetForm();
			setAdding(false);
		} catch {
			setSubmitError('knowledge.grants.errors.createFailed');
		}
	};

	return (
		<div className="flex flex-col gap-y-3">
			<div className="flex items-center justify-between">
				<h3 className="text-[12px] font-semibold tracking-[0.04em] text-ink-500 uppercase">
					{t('knowledge.grants.title')}
					<span className="text-text-data ml-2 font-mono text-[11px] tracking-normal normal-case">
						{grants.length}
					</span>
				</h3>
				{canManage && !adding && (
					<Button variant="outline" size="sm" onClick={() => setAdding(true)}>
						<UserPlus className="size-3.5" />
						{t('knowledge.grants.addButton')}
					</Button>
				)}
			</div>

			{error && <p className="text-destructive text-sm">{error.message}</p>}

			{grants.length === 0 && !adding ? (
				<p className="text-muted-foreground text-xs">
					{t('knowledge.grants.emptyTitle')}
				</p>
			) : (
				<div className="flex flex-col gap-y-2">
					{grants.map((g) => (
						<div
							key={g.id}
							className="group flex items-center gap-x-2 rounded-[8px] bg-card px-3.5 py-2.5 shadow-1"
						>
							<div className="bg-surface-muted grid size-7 shrink-0 place-items-center rounded-md text-ink-500">
								{g.principalType === 'GROUP' ? (
									<Users className="size-3.5" />
								) : (
									<User className="size-3.5" />
								)}
							</div>
							<div className="flex min-w-0 flex-1 flex-col">
								<span className="truncate text-[13.5px] font-medium text-ink-900">
									{g.principalName}
								</span>
								<span className="text-[11px] text-muted-foreground">
									{t(`knowledge.grants.principalType.${g.principalType.toLowerCase()}`)}
								</span>
							</div>
							<Badge variant="outline" className="font-mono">
								{g.permission}
							</Badge>
							{canManage && (
								<Button
									variant="ghost"
									size="icon-xs"
									className="opacity-0 transition-opacity group-hover:opacity-100"
									onClick={() => deleteGrant(g.id)}
									title={t('knowledge.grants.remove')}
								>
									<Trash2 className="size-3.5" />
								</Button>
							)}
						</div>
					))}
				</div>
			)}

			{adding && canManage && (
				<>
					<Separator />
					<FieldGroup>
						<Field orientation="horizontal">
							<FieldLabel>
								{t('knowledge.grants.principalType.label')}
							</FieldLabel>
							<div className="flex gap-2">
								{(['GROUP', 'USER'] as GrantPrincipalType[]).map((pt) => (
									<Button
										type="button"
										key={pt}
										size="sm"
										variant={principalType === pt ? 'default' : 'outline'}
										onClick={() => setPrincipalType(pt)}
									>
										{t(`knowledge.grants.principalType.${pt.toLowerCase()}`)}
									</Button>
								))}
							</div>
						</Field>

						{principalType === 'GROUP' ? (
							<Field orientation="horizontal">
								<FieldLabel>{t('knowledge.grants.group.label')}</FieldLabel>
								{groups.length === 0 ? (
									<span className="text-[11px] text-muted-foreground">
										{t('knowledge.grants.group.empty')}
									</span>
								) : (
									<select
										value={groupId}
										onChange={(e) => setGroupId(e.target.value)}
										className="border-border bg-card h-9 w-full rounded-md border px-2 text-sm"
									>
										<option value="" disabled>
											{t('knowledge.grants.group.placeholder')}
										</option>
										{groups.map((g) => (
											<option key={g.id} value={g.id}>
												{g.name}
											</option>
										))}
									</select>
								)}
							</Field>
						) : (
							<Field orientation="horizontal">
								<FieldLabel>{t('knowledge.grants.user.id.label')}</FieldLabel>
								<Input
									value={userId}
									onChange={(e) => setUserId(e.target.value)}
									placeholder={t('knowledge.grants.user.id.placeholder')}
								/>
							</Field>
						)}

						<Field orientation="horizontal">
							<FieldLabel>{t('knowledge.grants.permission.label')}</FieldLabel>
							<div className="flex gap-2">
								{(['READ', 'WRITE'] as KnowledgeBasePermission[]).map((p) => (
									<Button
										type="button"
										key={p}
										size="sm"
										variant={permission === p ? 'default' : 'outline'}
										onClick={() => setPermission(p)}
									>
										{t(`knowledge.grants.permission.${p.toLowerCase()}`)}
									</Button>
								))}
							</div>
						</Field>

						{submitError && (
							<p className="text-destructive text-sm">{t(submitError)}</p>
						)}

						<div className="flex justify-end gap-2">
							<Button
								variant="ghost"
								size="sm"
								onClick={() => {
									resetForm();
									setAdding(false);
								}}
							>
								{t('common.cancel')}
							</Button>
							<Button size="sm" onClick={handleAdd}>
								<Plus className="size-3.5" />
								{t('knowledge.grants.add')}
							</Button>
						</div>
					</FieldGroup>
				</>
			)}
		</div>
	);
}
