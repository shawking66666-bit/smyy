package com.tipdm.agentplatform.service;

import com.tipdm.agentplatform.domain.ResourceStatus;
import com.tipdm.agentplatform.domain.Skill;
import com.tipdm.agentplatform.repository.SkillRepository;
import com.tipdm.agentplatform.web.dto.CommonDtos.PageResponse;
import com.tipdm.agentplatform.web.dto.SkillDtos.SkillRequest;
import com.tipdm.agentplatform.web.dto.SkillDtos.SkillResponse;
import com.tipdm.agentplatform.web.error.ApiException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.UUID;

@Service
public class SkillService {

    private final SkillRepository repository;

    public SkillService(SkillRepository repository) {
        this.repository = repository;
    }

    public PageResponse<SkillResponse> list(String search, ResourceStatus status, int page, int size) {
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100));
        Page<Skill> result;
        if (StringUtils.hasText(search) && status != null) {
            result = repository.findByNameContainingIgnoreCaseAndStatus(search.trim(), status, pageable);
        } else if (StringUtils.hasText(search)) {
            result = repository.findByNameContainingIgnoreCase(search.trim(), pageable);
        } else if (status != null) {
            result = repository.findByStatus(status, pageable);
        } else {
            result = repository.findAll(pageable);
        }
        return new PageResponse<>(
                result.getContent().stream().map(this::toResponse).toList(),
                result.getNumber(),
                result.getSize(),
                result.getTotalElements(),
                result.getTotalPages());
    }

    public SkillResponse get(UUID id) {
        return toResponse(requireSkill(id));
    }

    @Transactional
    public SkillResponse create(SkillRequest request) {
        if (repository.existsByNameIgnoreCase(request.name().trim())) {
            throw ApiException.conflict("技能名称已存在: " + request.name());
        }
        Skill skill = new Skill();
        apply(skill, request);
        return toResponse(repository.save(skill));
    }

    @Transactional
    public SkillResponse update(UUID id, SkillRequest request) {
        Skill skill = requireSkill(id);
        repository.findByNameIgnoreCase(request.name().trim())
                .filter(existing -> !existing.getId().equals(id))
                .ifPresent(existing -> {
                    throw ApiException.conflict("技能名称已存在: " + request.name());
                });
        apply(skill, request);
        return toResponse(repository.save(skill));
    }

    @Transactional
    public SkillResponse updateStatus(UUID id, ResourceStatus status) {
        Skill skill = requireSkill(id);
        skill.setStatus(status);
        return toResponse(repository.save(skill));
    }

    @Transactional
    public void delete(UUID id) {
        requireSkill(id);
        repository.deleteById(id);
    }

    private Skill requireSkill(UUID id) {
        return repository.findById(id).orElseThrow(() -> ApiException.notFound("技能不存在: " + id));
    }

    private void apply(Skill skill, SkillRequest request) {
        skill.setName(request.name().trim());
        skill.setDescription(request.description());
        skill.setImplementationType(StringUtils.hasText(request.implementationType())
                ? request.implementationType().trim() : "skill");
        skill.setStatus(request.status() == null ? ResourceStatus.active : request.status());
        skill.setCreatedBy(request.createdBy());
        skill.setContent(request.content());
        skill.setResources(request.resources());
        skill.setOriginDir(request.originDir());
    }

    private SkillResponse toResponse(Skill skill) {
        return new SkillResponse(
                skill.getId(),
                skill.getName(),
                skill.getDescription(),
                skill.getImplementationType(),
                skill.getStatus(),
                skill.getCreatedBy(),
                skill.getCreatedAt(),
                skill.getUpdatedAt(),
                skill.getContent(),
                skill.getResources(),
                skill.getOriginDir());
    }
}
