package com.tipdm.agentplatform.harness;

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

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 已展开附件内容的兜底截断（运行在框架 {@code AtPathExpansionMiddleware} 之后）。
 *
 * <p>{@link AttachmentInlineGuardMiddleware} 只挡「会话附件目录（uploads/）里的大文件」。
 * 用户消息里还可能出现其它 {@code @path} 引用（工作区产物、AGENTS.md、日志目录等），
 * 框架同样会把整份内容展开成 {@code <attached_file>…</attached_file>} 追加进消息，
 * 超大文件一样会撑爆上下文并落进会话历史。本中间件对这些已展开的块做长度兜底：
 * 超过 {@code maxInlineChars} 时保留头尾、中段替换为省略提示。</p>
 *
 * <p><b>顺序</b>：{@code order()=0}，低于默认值 1 —— 排序为 order 降序，值小者在链的内层，
 * 因此一定晚于框架展开执行（此时块已存在，才有内容可截断）。</p>
 */
public class ExpandedAttachmentTruncationMiddleware implements MiddlewareBase {

    private static final Logger log =
            LoggerFactory.getLogger(ExpandedAttachmentTruncationMiddleware.class);

    private static final Pattern ATTACHED_FILE_BLOCK =
            Pattern.compile("<attached_file\\s+path=\"([^\"]+)\">([\\s\\S]*?)</attached_file>");

    /** 保留的头部字符数（前段通常是标题/结构，信息密度最高）。 */
    private static final int HEAD_CHARS = 3000;

    /** 保留的尾部字符数。 */
    private static final int TAIL_CHARS = 800;

    private final int maxInlineChars;

    public ExpandedAttachmentTruncationMiddleware(int maxInlineChars) {
        this.maxInlineChars = maxInlineChars;
    }

    /** 必须晚于框架 @path 展开：截断的对象是展开产物。 */
    @Override
    public int order() {
        return 0;
    }

    @Override
    public Flux<AgentEvent> onAgent(
            Agent agent,
            RuntimeContext ctx,
            AgentInput input,
            Function<AgentInput, Flux<AgentEvent>> next) {
        List<Msg> msgs = input.msgs();
        List<Msg> rewritten = null;
        for (int i = 0; i < msgs.size(); i++) {
            Msg msg = msgs.get(i);
            if (msg.getRole() != MsgRole.USER) {
                continue;
            }
            String text = msg.getTextContent();
            if (text == null || !text.contains("<attached_file")) {
                continue;
            }
            String shrunk = shrink(text);
            if (shrunk == null) {
                continue;
            }
            if (rewritten == null) {
                rewritten = new ArrayList<>(msgs);
            }
            rewritten.set(i, msg.withContent(List.of(TextBlock.builder().text(shrunk).build())));
        }
        if (rewritten == null) {
            return next.apply(input);
        }
        return next.apply(new AgentInput(rewritten));
    }

    /** @return 截断后的文本；无块超限时返回 null。 */
    private String shrink(String text) {
        Matcher m = ATTACHED_FILE_BLOCK.matcher(text);
        StringBuilder sb = new StringBuilder();
        int last = 0;
        boolean changed = false;
        while (m.find()) {
            String path = m.group(1);
            String content = m.group(2);
            if (content.length() <= maxInlineChars) {
                continue;
            }
            String head = content.substring(0, Math.min(HEAD_CHARS, content.length()));
            String tail = content.length() > HEAD_CHARS + TAIL_CHARS
                    ? content.substring(content.length() - TAIL_CHARS)
                    : "";
            sb.append(text, last, m.start());
            sb.append("<attached_file path=\"").append(path).append("\">\n")
                    .append(head.strip())
                    .append("\n\n…（此处省略 ")
                    .append(content.length() - head.length() - tail.length())
                    .append(" 字符：文件内容超过内联上限，仅保留头尾。需要完整内容请用 read_file / grep / execute 按路径 ")
                    .append(path)
                    .append(" 按需读取。）…\n\n")
                    .append(tail.strip())
                    .append("\n</attached_file>");
            last = m.end();
            changed = true;
            log.info("附件展开内容超限已截断：path={} chars={} limit={}", path, content.length(), maxInlineChars);
        }
        if (!changed) {
            return null;
        }
        sb.append(text, last, text.length());
        return sb.toString();
    }
}
