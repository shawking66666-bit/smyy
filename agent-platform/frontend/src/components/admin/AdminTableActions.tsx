import { MoreHorizontal, Pencil, Power, PowerOff, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PermissionGuard } from '@/components/auth/PermissionGuard';

interface AdminTableActionsProps {
	/** 编辑按钮文案（hover tooltip），默认「编辑」 */
	editLabel?: string;
	onEdit: () => void;
	/** 当前是否启用（决定「停用」/「启用」菜单项文案 + 图标） */
	isActive: boolean;
	/** 「停用」文案，默认「停用」 */
	activeLabel?: string;
	/** 「启用」文案，默认「启用」 */
	inactiveLabel?: string;
	onToggle: () => void;
	/** 删除前的 window.confirm 文案；不传则直接调 onRemove */
	removeConfirm?: string;
	onRemove: () => void;
	/**
	 * 三类操作分别配置权限码。
	 * 不传或传空数组时保持原有行为，避免影响其他页面。
	 */
	editPermissions?: string[];
	togglePermissions?: string[];
	removePermissions?: string[];
	/**
	 * 只读模式（文件驱动 Agent）：真相源是工作区里的定义文件，管理端一律不允许
	 * 编辑/启停/删除。此处保留原有按钮形态（避免同一列出现两种视觉语言）但整列
	 * 置灰不可点，把「为什么点不动」放进 title，而不是让用户点进去再吃一个 409。
	 *
	 * 对话入口不在此组件内（它在列表页单独渲染），因此不受只读影响。
	 */
	readOnly?: boolean;
	/** 只读原因（title 文案）。 */
	readOnlyLabel?: string;
}

/**
 * 表格操作列的共享单元格（石墨风格）：
 * - 编辑 → icon-sm ghost 按钮（Pencil）
 * - 停用/启用 + 删除 → icon-sm ghost 按钮触发 DropdownMenu
 *
 * 停用/启用项带 Power / PowerOff 图标，与编辑/删除的图标风格保持一致。
 *
 * 原 3 胶囊（编辑 / 停用 / 删除） → 2 个图标按钮，密度更低、视觉更克制。
 */
export function AdminTableActions({
	editLabel = '编辑',
	onEdit,
	editPermissions = [],
	isActive,
	activeLabel = '停用',
	inactiveLabel = '启用',
	onToggle,
	togglePermissions = [],
	removeConfirm,
	onRemove,
	removePermissions = [],
	readOnly = false,
	readOnlyLabel = '文件驱动 Agent：由工作区文件定义，管理端不可编辑 / 启停 / 删除',
}: AdminTableActionsProps) {
	if (readOnly) {
		return (
			<div className="flex items-center justify-end gap-0.5" title={readOnlyLabel}>
				<Button variant="ghost" size="icon-sm" disabled aria-label={readOnlyLabel}>
					<Pencil className="size-3.5" />
				</Button>
				<Button variant="ghost" size="icon-sm" disabled aria-label={readOnlyLabel}>
					<MoreHorizontal className="size-3.5" />
				</Button>
			</div>
		);
	}
	return (
		<div className="flex items-center justify-end gap-0.5">
			<PermissionGuard permissions={editPermissions}>
				<Button
					variant="ghost"
					size="icon-sm"
					title={editLabel}
					aria-label={editLabel}
					onClick={(e) => {
						e.stopPropagation();
						onEdit();
					}}
				>
					<Pencil className="size-3.5" />
				</Button>
			</PermissionGuard>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button variant="ghost" size="icon-sm" title="更多操作" aria-label="更多操作">
						<MoreHorizontal className="size-3.5" />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-auto">
					<PermissionGuard permissions={togglePermissions}>
						<DropdownMenuItem
							onClick={(e) => {
								e.stopPropagation();
								onToggle();
							}}
						>
							{isActive ? (
								<PowerOff className="size-4" />
							) : (
								<Power className="size-4" />
							)}
							{isActive ? activeLabel : inactiveLabel}
						</DropdownMenuItem>
					</PermissionGuard>
					<PermissionGuard permissions={removePermissions}>
						<DropdownMenuItem
							variant="destructive"
							onClick={(e) => {
								e.stopPropagation();
								if (removeConfirm && !window.confirm(removeConfirm)) return;
								onRemove();
							}}
						>
							<Trash2 className="size-4" />
							删除
						</DropdownMenuItem>
					</PermissionGuard>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}