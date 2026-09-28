import type { ReactNode } from "react"

import {useAuth} from "@/hooks/useAuth"

interface Props{
    children: ReactNode;
    permissions: string[];
    feedback?: ReactNode;
}

export function PermissionGuard({children, permissions, feedback=null} : Props){
    const { user } = useAuth();
    if (!user || !permissions.every(code => user.permissions.includes(code))) return <>{feedback}</>
    return <>{children}</>
}