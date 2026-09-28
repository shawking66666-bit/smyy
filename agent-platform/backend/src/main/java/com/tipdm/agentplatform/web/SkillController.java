package com.tipdm.agentplatform.web;

import com.tipdm.agentplatform.domain.ResourceStatus;
import com.tipdm.agentplatform.service.SkillService;
import com.tipdm.agentplatform.web.auth.RequirePermission;
import com.tipdm.agentplatform.web.dto.CommonDtos.PageResponse;
import com.tipdm.agentplatform.web.dto.CommonDtos.StatusRequest;
import com.tipdm.agentplatform.web.dto.SkillDtos.SkillRequest;
import com.tipdm.agentplatform.web.dto.SkillDtos.SkillResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/skills")
public class SkillController {

    private final SkillService service;

    public SkillController(SkillService service) {
        this.service = service;
    }

    @GetMapping
    public PageResponse<SkillResponse> list(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) ResourceStatus status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return service.list(search, status, page, size);
    }

    @GetMapping("/{id}")
    public SkillResponse get(@PathVariable UUID id) {
        return service.get(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @RequirePermission("skill:new")
    public SkillResponse create(@Valid @RequestBody SkillRequest request) {
        return service.create(request);
    }

    @PutMapping("/{id}")
    @RequirePermission("skill:edit")
    public SkillResponse update(@PathVariable UUID id, @Valid @RequestBody SkillRequest request) {
        return service.update(id, request);
    }

    @PatchMapping("/{id}/status")
    @RequirePermission("skill:switch")
    public SkillResponse updateStatus(@PathVariable UUID id, @Valid @RequestBody StatusRequest request) {
        return service.updateStatus(id, request.status());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @RequirePermission("skill:remove")
    public void delete(@PathVariable UUID id) {
        service.delete(id);
    }
}
