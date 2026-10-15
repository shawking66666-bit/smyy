package com.tipdm.agentplatform.web;

import com.tipdm.agentplatform.service.SmyyQuestionPolicy.State;
import com.tipdm.agentplatform.service.SmyyQuestionWorkflowService;
import com.tipdm.agentplatform.service.SmyyQuestionWorkflowService.Command;
import com.tipdm.agentplatform.service.SmyyQuestionWorkflowService.Receipt;
import com.tipdm.agentplatform.service.SmyyQuestionWorkflowService.Scope;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Opt-in foundation API; user identity comes from JWT, never from a request body. */
@RestController
@ConditionalOnProperty(name = "smyy.upgrade.question-workflow-enabled", havingValue = "true")
@RequestMapping("/api/agents/{agentId}/sessions/{sessionId}/smyy/cases/{caseId}/questions/{questionId}")
public class SmyyQuestionWorkflowController {
    private final SmyyQuestionWorkflowService service;
    private final SessionAccessGuard guard;

    public SmyyQuestionWorkflowController(SmyyQuestionWorkflowService service, SessionAccessGuard guard) {
        this.service = service;
        this.guard = guard;
    }

    @PutMapping
    public State initialize(@PathVariable String agentId, @PathVariable String sessionId,
                            @PathVariable String caseId, @PathVariable String questionId,
                            HttpServletRequest request) {
        return service.initialize(new Scope(agentId, sessionId, caseId, questionId), guard.requireUserId(request));
    }

    @GetMapping
    public State snapshot(@PathVariable String agentId, @PathVariable String sessionId,
                          @PathVariable String caseId, @PathVariable String questionId,
                          HttpServletRequest request) {
        return service.snapshot(new Scope(agentId, sessionId, caseId, questionId), guard.requireUserId(request));
    }

    @PostMapping("/commands")
    public Receipt command(@PathVariable String agentId, @PathVariable String sessionId,
                           @PathVariable String caseId, @PathVariable String questionId,
                           @RequestBody Command command, HttpServletRequest request) {
        return service.command(new Scope(agentId, sessionId, caseId, questionId),
                guard.requireUserId(request), command);
    }
}
