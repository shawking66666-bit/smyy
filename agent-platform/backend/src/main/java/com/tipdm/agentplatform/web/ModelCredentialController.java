package com.tipdm.agentplatform.web;

import com.tipdm.agentplatform.service.PermissionCodeCache;
import com.tipdm.agentplatform.service.credential.ModelCredentialService;
import com.tipdm.agentplatform.service.credential.ModelProviderRegistry;
import com.tipdm.agentplatform.web.auth.JwtInterceptor;
import com.tipdm.agentplatform.web.error.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 模型凭证管理（模型供应商 API Key 等接入配置，用户级）。
 *
 * <p>路径按平台规范用复数资源名（/api/credentials，2026-09-19 核对命名时由
 * 单数改齐，原单数形状来自被移植的旧 Python 服务）。权限模型：
 * 登录即持有自己的凭证（归属即权限，越权 404），页面级入口另由
 * {@code credential:manage} 权限码把门；密钥不回显、编辑保旧，
 * 见 {@link com.tipdm.agentplatform.service.credential.ModelCredentialService}。</p>
 */
@RestController
@RequestMapping("/api/credentials")
public class ModelCredentialController {

    private final ModelCredentialService service;
    private final ModelProviderRegistry registry;
    private final PermissionCodeCache permissionCodeCache;

    public ModelCredentialController(ModelCredentialService service,
                                     ModelProviderRegistry registry,
                                     PermissionCodeCache permissionCodeCache) {
        this.service = service;
        this.registry = registry;
        this.permissionCodeCache = permissionCodeCache;
    }

    /** 凭证列表（尾斜杠 + 无斜杠双映射）。 */
    @GetMapping({"", "/"})
    public Map<String, Object> list(HttpServletRequest request) {
        String userId = requireUser(request);
        List<Map<String, Object>> credentials = service.list(userId);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("credentials", credentials);
        body.put("total", credentials.size());
        return body;
    }

    /** 供应商 schema（新建 / 编辑表单按它动态渲染；侧栏分组按 properties.type.const）。 */
    @GetMapping("/schemas")
    public Map<String, Object> schemas() {
        return Map.of("schemas", registry.schemas());
    }

    @PostMapping({"", "/"})
    public Map<String, Object> create(@RequestBody Map<String, Object> body,
                                      HttpServletRequest request) {
        String userId = requireUser(request);
        return service.create(userId, body, canManagePlatform(userId));
    }

    @PatchMapping("/{id}")
    public Map<String, Object> update(@PathVariable("id") String id,
                                      @RequestBody Map<String, Object> body,
                                      HttpServletRequest request) {
        String userId = requireUser(request);
        return service.update(userId, id, body);
    }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable("id") String id,
                                      HttpServletRequest request) {
        String userId = requireUser(request);
        service.delete(userId, id);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("deleted", true);
        return body;
    }

    private String requireUser(HttpServletRequest request) {
        String userId = JwtInterceptor.resolveUserId(request);
        if (userId == null || userId.isBlank() || JwtInterceptor.ANONYMOUS_USER.equals(userId)) {
            throw ApiException.unauthorized("未登录或登录已过期，请重新登录");
        }
        return userId;
    }

    /** 是否持有 credential:manage 权限码（决定能否创建平台共享凭证）。 */
    private boolean canManagePlatform(String userId) {
        try {
            return permissionCodeCache.read(java.util.UUID.fromString(userId))
                    .map(perms -> perms.contains("credential:manage"))
                    .orElse(false);
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
