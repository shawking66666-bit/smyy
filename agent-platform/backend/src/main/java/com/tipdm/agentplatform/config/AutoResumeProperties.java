package com.tipdm.agentplatform.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 自动续跑总开关。
 *
 * <p>开启时，平台会在多种场景下自动拉起/续跑空闲会话：重启时排空历史 wakeup
 * 恢复在途 run、inbox 补醒、停滞看护补醒、子任务终态补投递、run 静默恢复、
 * 在途任务丢失后的唤醒等。</p>
 *
 * <p>关闭后上述自动动作全部停用（只保留不涉及「续跑」的纯记账/清理，例如把
 * 丢失任务标记 FAILED、释放僵尸 run 占用），会话仅在用户手动发消息时才会继续。</p>
 */
@Component
@ConfigurationProperties(prefix = "agent-platform.auto-resume")
public class AutoResumeProperties {

    /** 是否允许平台自动拉起/续跑空闲会话。默认关闭。 */
    private boolean enabled = false;

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }
}
