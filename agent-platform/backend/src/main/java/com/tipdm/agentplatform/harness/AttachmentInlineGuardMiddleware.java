package com.tipdm.agentplatform.harness;

import com.tipdm.agentplatform.service.SessionWorkspaceManager;
import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.middleware.AgentInput;
import io.agentscope.core.middleware.MiddlewareBase;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import reactor.core.publisher.Flux;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 会话附件「大文件不内联」守卫（运行在框架 {@code AtPathExpansionMiddleware} 之前）。
 *
 * <p><b>为什么需要</b>：框架会把用户消息里的 {@code @uploads/xxx} 引用展开成
 * {@code <attached_file>整份文件原文</attached_file>} 追加进消息，而该消息会进入
 * agent state 与会话 transcript。2026-09-12 实测：用户上传 16KB 日志后，会话里那条
 * 用户消息变成 12.8 万字符，之后<b>每一轮</b>都要把它重新发给模型（约 3 万 token/轮），
 * 前端也会渲染出塞满文件原文的巨型气泡。</p>
 *
 * <p><b>做法</b>：对超过 {@code maxInlineBytes} 的附件，把引用前缀 {@code @} 摘掉
 * （写成 {@code uploads/xxx}）并追加一句降级提示——框架的正则只认 {@code @} 开头的引用，
 * 于是不会展开、不会读文件；模型改为需要时用 read_file / grep / execute 按该路径按需读取。
 * 小附件保持 {@code @uploads/xxx} 原样，继续享受内联展开的便利。</p>
 *
 * <p><b>顺序</b>：本中间件 {@code order()=2}，高于 {@link MiddlewareBase#order()} 默认值 1
 * （排序为 order 降序，值大者在外层先执行），因此一定早于框架的 @path 展开。</p>
 *
 * <p><b>前端配合</b>：去掉 {@code @} 的引用仍是平台约定的附件标记，前端
 * {@code parseRefsFromText} 兼容两种形态，用户气泡里照常显示附件 chip。</p>
 */
public class AttachmentInlineGuardMiddleware implements MiddlewareBase {

    private static final Logger log = LoggerFactory.getLogger(AttachmentInlineGuardMiddleware.class);

    /** 平台约定的会话附件相对路径前缀。 */
    private static final String UPLOADS_PREFIX = "uploads/";

    /**
     * 引用 token：{@code @uploads/<name>}。名称在平台上盘时已 ASCII 化
     * （见 AttachmentController#toAsciiFileName），故用保守字符集，避免吞掉中文标点。
     */
    private static final Pattern UPLOAD_REF =
            Pattern.compile("@(" + UPLOADS_PREFIX + "[A-Za-z0-9._-]+)");

    private final SessionWorkspaceManager sessionWorkspaceManager;
    private final long maxInlineBytes;

    public AttachmentInlineGuardMiddleware(
            SessionWorkspaceManager sessionWorkspaceManager, long maxInlineBytes) {
        this.sessionWorkspaceManager = sessionWorkspaceManager;
        this.maxInlineBytes = maxInlineBytes;
    }

    /** 大文件守卫必须先于框架 @path 展开执行。 */
    @Override
    public int order() {
        return 2;
    }

    @Override
    public Flux<AgentEvent> onAgent(
            Agent agent,
            RuntimeContext ctx,
            AgentInput input,
            Function<AgentInput, Flux<AgentEvent>> next) {
        List<Msg> rewritten = null;
        List<Msg> msgs = input.msgs();
        for (int i = 0; i < msgs.size(); i++) {
            Msg msg = msgs.get(i);
            if (msg.getRole() != MsgRole.USER) {
                continue;
            }
            String text = msg.getTextContent();
            if (text == null || !text.contains("@uploads/")) {
                continue;
            }
            Msg guarded = guard(msg, text, ctx);
            if (guarded == null) {
                continue;
            }
            if (rewritten == null) {
                rewritten = new ArrayList<>(msgs);
            }
            rewritten.set(i, guarded);
        }
        if (rewritten == null) {
            return next.apply(input);
        }
        return next.apply(new AgentInput(rewritten));
    }

    /** @return 改写后的消息；无需改写时返回 null。 */
    private Msg guard(Msg msg, String text, RuntimeContext ctx) {
        Path uploadsDir = resolveUploadsDir(ctx);
        if (uploadsDir == null) {
            return null;
        }
        Matcher m = UPLOAD_REF.matcher(text);
        StringBuilder sb = new StringBuilder();
        List<String> degraded = new ArrayList<>();
        int last = 0;
        boolean changed = false;
        while (m.find()) {
            String relative = m.group(1);
            String fileName = relative.substring(UPLOADS_PREFIX.length());
            long size = sizeOf(uploadsDir, fileName);
            // 读不到大小（文件已删/权限不足）时不改写：让框架按原逻辑处理，避免误伤
            if (size < 0 || size <= maxInlineBytes) {
                continue;
            }
            sb.append(text, last, m.start());
            sb.append(relative);
            last = m.end();
            degraded.add(fileName + "（" + humanSize(size) + "）");
            changed = true;
        }
        if (!changed) {
            return null;
        }
        sb.append(text, last, text.length());
        sb.append("\n\n（以下附件体积超过内联上限 ")
                .append(humanSize(maxInlineBytes))
                .append("，未随消息注入内容：")
                .append(String.join("、", degraded))
                .append("。需要时请用 read_file 读取 ")
                .append(UPLOADS_PREFIX)
                .append("<文件名>，或用 grep / execute 按需检索，不要臆测其内容。）");
        log.info("附件超过内联上限，已降级为按需读取：{} (limit={}B)", degraded, maxInlineBytes);
        return msg.withContent(List.of(TextBlock.builder().text(sb.toString()).build()));
    }

    private Path resolveUploadsDir(RuntimeContext ctx) {
        if (ctx == null) {
            return null;
        }
        String sessionId = ctx.getSessionId();
        String agentId = ctx.get("agentId");
        if (sessionId == null || sessionId.isBlank() || agentId == null || agentId.isBlank()) {
            return null;
        }
        try {
            return sessionWorkspaceManager.resolveSessionDir(agentId, sessionId).resolve("uploads");
        } catch (RuntimeException e) {
            log.debug("解析会话上传目录失败（跳过内联守卫）: {}", e.getMessage());
            return null;
        }
    }

    /** @return 文件字节数；不存在或不可读时返回 -1。 */
    private static long sizeOf(Path uploadsDir, String fileName) {
        if (fileName.isBlank() || fileName.contains("/") || fileName.contains("\\")
                || fileName.contains("..")) {
            return -1;
        }
        Path target = uploadsDir.resolve(fileName).normalize();
        if (!target.startsWith(uploadsDir)) {
            return -1;
        }
        try {
            return Files.isRegularFile(target) ? Files.size(target) : -1;
        } catch (IOException e) {
            return -1;
        }
    }

    private static String humanSize(long bytes) {
        if (bytes < 1024) {
            return bytes + " B";
        }
        if (bytes < 1024 * 1024) {
            return String.format("%.1f KB", bytes / 1024.0);
        }
        return String.format("%.1f MB", bytes / 1024.0 / 1024.0);
    }
}
