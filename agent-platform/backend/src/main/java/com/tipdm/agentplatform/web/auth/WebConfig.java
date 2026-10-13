package com.tipdm.agentplatform.web.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tipdm.agentplatform.config.ProblemCoverProperties;
import com.tipdm.agentplatform.service.JwtService;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.List;

@Configuration
public class WebConfig implements WebMvcConfigurer {

    private final JwtInterceptor jwtInterceptor;

    private final ProblemCoverProperties problemCoverProperties;

    public WebConfig(JwtInterceptor jwtInterceptor, ProblemCoverProperties problemCoverProperties) {
        this.jwtInterceptor = jwtInterceptor;
        this.problemCoverProperties = problemCoverProperties;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        // 认证拦截器：解析 Bearer token 并暴露用户信息。
        // 鉴权一律由 @RequirePermission 切面按权限码完成——角色鉴权（@RequireAdmin）已移除，
        // 避免「角色」与「权限码」两套体系并存。
        registry.addInterceptor(jwtInterceptor)
            .addPathPatterns("/api/**")
            .excludePathPatterns("/api/auth/login", "/api/auth/refresh", "/api/auth/callback",
                    "/api/users/register", "/api/users/captcha/**");
    }

    /**
     * 首页题库封面的静态映射：{@code /covers/**} → 依次尝试「生成目录」→「jar 内的种子目录」。
     *
     * <p>Spring 的 {@code PathResourceResolver} 会按声明顺序取第一个**真正存在**的资源，
     * 于是天然得到「**运行期生成的优先、随包种子兜底**」，不需要任何拷贝代码。
     * 好处是新环境/生产环境不用重跑一次生成（那要花钱）也有封面。</p>
     *
     * <p>刻意落在非 {@code /api} 前缀下：首页是 {@code <img src>} 直接加载封面，浏览器不会带
     * {@code Authorization} 头；而下面那个过滤器的 urlPatterns 只有 {@code /api/*} 与 {@code /agui/*}，
     * 所以这条路径天然免鉴权。封面是公开素材，不含任何用户数据。</p>
     */
    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        String location = problemCoverProperties.root().toUri().toString();
        if (!location.endsWith("/")) {
            location = location + "/";
        }
        registry.addResourceHandler(problemCoverProperties.urlPrefix() + "/**")
                .addResourceLocations(location, ProblemCoverProperties.SEED_LOCATION);
    }

    /**
     * 全局 JWT 时效性过滤器：对 /api/** 与 /agui/** 强制要求有效 access token，
     * 不允许匿名访问。置于最高优先级，先于拦截器执行；token 缺失/无效/过期
     * 直接返回 401，由前端统一登出并跳转登录页。
     */
    @Bean
    public FilterRegistrationBean<JwtAuthFilter> jwtAuthFilterRegistration(
            ObjectMapper objectMapper, JwtService jwtService) {
        JwtAuthFilter filter = new JwtAuthFilter(jwtService, objectMapper);
        FilterRegistrationBean<JwtAuthFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setUrlPatterns(List.of("/api/*", "/agui/*"));
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE);
        return registration;
    }
}
