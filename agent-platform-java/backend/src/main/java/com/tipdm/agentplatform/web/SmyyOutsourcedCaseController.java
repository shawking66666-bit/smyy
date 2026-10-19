package com.tipdm.agentplatform.web;

import com.tipdm.agentplatform.domain.SmyyOutsourcedCase;
import com.tipdm.agentplatform.service.PermissionCodeCache;
import com.tipdm.agentplatform.service.SmyyOutsourcedCaseService;
import com.tipdm.agentplatform.web.auth.RequirePermission;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/smyy")
public class SmyyOutsourcedCaseController {

    private final SmyyOutsourcedCaseService service;

    public SmyyOutsourcedCaseController(SmyyOutsourcedCaseService service) {
        this.service = service;
    }

    @GetMapping("/cases")
    public CaseListResponse publicCases() {
        List<CaseView> items = service.list().stream().map(CaseView::from).toList();
        return new CaseListResponse(items, items.size());
    }

    @GetMapping("/cases/{protoId}")
    public CaseView publicCase(@PathVariable String protoId) {
        return CaseView.from(service.get(protoId));
    }

    @GetMapping("/admin/cases")
    @RequirePermission(PermissionCodeCache.ADMIN_ACCESS)
    public CaseListResponse adminCases() {
        List<CaseView> items = service.list().stream().map(CaseView::from).toList();
        return new CaseListResponse(items, items.size());
    }

    @PostMapping("/admin/cases")
    @ResponseStatus(HttpStatus.CREATED)
    @RequirePermission(PermissionCodeCache.ADMIN_ACCESS)
    public CaseView upsert(@RequestBody Map<String, Object> request) {
        return CaseView.from(service.upsert(request));
    }

    @PutMapping("/admin/cases/{protoId}/sections/{section}")
    @RequirePermission(PermissionCodeCache.ADMIN_ACCESS)
    public CaseView replaceSection(@PathVariable String protoId,
                                   @PathVariable String section,
                                   @RequestBody SectionRequest request) {
        return CaseView.from(service.replaceSection(protoId, section, request.content()));
    }

    @DeleteMapping("/admin/cases/{protoId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @RequirePermission(PermissionCodeCache.ADMIN_ACCESS)
    public void delete(@PathVariable String protoId) {
        service.delete(protoId);
    }

    public record CaseListResponse(List<CaseView> items, int total) {
    }

    public record SectionRequest(String content) {
    }

    public record CaseView(
            UUID id,
            String protoId,
            String slug,
            String title,
            String tag,
            String category,
            String source,
            String status,
            String guideHtml,
            String animationHtml,
            String animationSegmentsJson,
            String codeText,
            String resultHtml,
            String replayHtml,
            String guideFileName,
            String guideFilesJson,
            String animationFileName,
            String codeFileName,
            String codeFilesJson,
            String resultFileName,
            String resultFilesJson,
            int version,
            Instant createdAt,
            Instant updatedAt
    ) {
        static CaseView from(SmyyOutsourcedCase c) {
            return new CaseView(
                    c.getId(),
                    c.getProtoId(),
                    c.getSlug(),
                    c.getTitle(),
                    c.getTag(),
                    c.getCategory(),
                    c.getSource(),
                    c.getStatus(),
                    c.getGuideHtml(),
                    c.getAnimationHtml(),
                    c.getAnimationSegmentsJson(),
                    c.getCodeText(),
                    c.getResultHtml(),
                    c.getReplayHtml(),
                    c.getGuideFileName(),
                    c.getGuideFilesJson(),
                    c.getAnimationFileName(),
                    c.getCodeFileName(),
                    c.getCodeFilesJson(),
                    c.getResultFileName(),
                    c.getResultFilesJson(),
                    c.getVersion(),
                    c.getCreatedAt(),
                    c.getUpdatedAt()
            );
        }
    }
}
