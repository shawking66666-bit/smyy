package com.tipdm.agentplatform.service;

import com.tipdm.agentplatform.web.error.ApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 运行态工作区管理器的路径安全与目录托管行为验证。
 */
class SessionWorkspaceManagerTest {

    @TempDir
    Path tempDir;

    private SessionWorkspaceManager newManager() {
        return new SessionWorkspaceManager(tempDir.toString());
    }

    @Test
    void ensureSessionDir_createsAgentSessionLayers() throws IOException {
        SessionWorkspaceManager manager = newManager();
        Path dir = manager.ensureSessionDir("agent-1", "wb-session-1");

        assertTrue(Files.isDirectory(dir));
        assertEquals(tempDir.resolve("runtimes/agent-1/wb-session-1"), dir);
        // 二次调用必须幂等
        assertEquals(dir, manager.ensureSessionDir("agent-1", "wb-session-1"));
    }

    @Test
    void resolveRuntimeRoot_rejectsTraversal() {
        SessionWorkspaceManager manager = newManager();
        assertThrows(ApiException.class, () -> manager.resolveRuntimeRoot(".."));
        assertThrows(ApiException.class, () -> manager.resolveRuntimeRoot("../evil"));
        assertThrows(ApiException.class, () -> manager.resolveRuntimeRoot("/abs/path"));
        assertThrows(ApiException.class, () -> manager.resolveRuntimeRoot("a/b"));
    }

    @Test
    void resolveSessionDir_rejectsTraversalInSession() {
        SessionWorkspaceManager manager = newManager();
        assertThrows(ApiException.class, () -> manager.resolveSessionDir("agent-1", "../s"));
        assertThrows(ApiException.class, () -> manager.resolveSessionDir("agent-1", "s/../escape"));
    }

    @Test
    void resolveAgentDefinitionDir_supportsRelativeAndAbsolute() {
        SessionWorkspaceManager manager = newManager();
        Path relative = manager.resolveAgentDefinitionDir("agents/abc");
        assertEquals(tempDir.resolve("agents/abc"), relative);

        Path abs = tempDir.resolve("agents/xyz").toAbsolutePath();
        assertEquals(abs, manager.resolveAgentDefinitionDir(abs.toString()));
    }

    @Test
    void resolveAgentDefinitionDir_rejectsEscape() {
        SessionWorkspaceManager manager = newManager();
        assertThrows(ApiException.class, () -> manager.resolveAgentDefinitionDir("../outside"));
        assertThrows(ApiException.class, () -> manager.resolveAgentDefinitionDir("/etc/passwd"));
    }

    @Test
    void deleteSessionDir_removesSessionOnly() throws IOException {
        SessionWorkspaceManager manager = newManager();
        Path s1 = manager.ensureSessionDir("agent-1", "wb-s1");
        Path s2 = manager.ensureSessionDir("agent-1", "wb-s2");
        Files.writeString(s1.resolve("产物.md"), "x");

        manager.deleteSessionDir("agent-1", "user-1", "wb-s1");

        assertFalse(Files.exists(s1));
        assertTrue(Files.isDirectory(s2));
    }

    /** 子会话目录的归属来自框架 spawn registry：只清理本会话派生的子目录，兄弟会话不受影响。 */
    @Test
    void deleteSessionDir_removesSubagentWorkspacesBoundToParentSession() throws IOException {
        SessionLineageService lineage = org.mockito.Mockito.mock(SessionLineageService.class);
        org.mockito.Mockito.when(lineage.subSessionsOf("user-1", "wb-parent"))
                .thenReturn(java.util.List.of("sub-child-1"));
        SessionWorkspaceManager manager = new SessionWorkspaceManager(tempDir.toString(), lineage);
        manager.ensureSessionDir("agent-1", "wb-parent");
        Path sub = tempDir.resolve("runtimes/agent-1/sub-child-1");
        Files.createDirectories(sub.resolve("全局DB/书/组件"));
        Files.writeString(sub.resolve("全局DB/书/组件/知识准备_v1.0.md"), "# x");
        Path unrelated = tempDir.resolve("runtimes/agent-1/sub-child-2");
        Files.createDirectories(unrelated);
        Files.writeString(unrelated.resolve("note.txt"), "别的会话的产物");

        manager.deleteSessionDir("agent-1", "user-1", "wb-parent");

        assertFalse(Files.exists(sub));
        assertTrue(Files.isDirectory(unrelated));
    }

    /** 没有血缘服务（纯目录操作）时只删本会话目录，不抛异常。 */
    @Test
    void deleteSessionDir_withoutLineage_removesSessionOnly() throws IOException {
        SessionWorkspaceManager manager = newManager();
        Path dir = manager.ensureSessionDir("agent-1", "wb-lone");
        Files.createDirectories(tempDir.resolve("runtimes/agent-1/sub-orphan"));

        manager.deleteSessionDir("agent-1", "user-1", "wb-lone");

        assertFalse(Files.exists(dir));
        assertTrue(Files.isDirectory(tempDir.resolve("runtimes/agent-1/sub-orphan")));
    }
}
