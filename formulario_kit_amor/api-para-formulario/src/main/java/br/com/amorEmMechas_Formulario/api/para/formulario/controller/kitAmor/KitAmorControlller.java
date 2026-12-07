package br.com.amorEmMechas_Formulario.api.para.formulario.controller.kitAmor;

import br.com.amorEmMechas_Formulario.api.para.formulario.dto.kitAmor.KitAmorRequestDto;
import br.com.amorEmMechas_Formulario.api.para.formulario.dto.kitAmor.KitAmorResponseDto;
import br.com.amorEmMechas_Formulario.api.para.formulario.service.kitAmor.KitAmorService;
import br.com.amorEmMechas_Formulario.api.para.formulario.security.JwtTokenProvider;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.LocalDate;
import java.util.List;

@Tag(name = "Kit do Amor", description = "Gerenciamento dos kits de peruca")
@RestController
@RequestMapping("/kits")
public class KitAmorControlller {

    private KitAmorService service; // corrigido: era public
    private JwtTokenProvider jwtTokenProvider;

    public KitAmorControlller(KitAmorService service, JwtTokenProvider jwtTokenProvider) {
        this.service = service;
        this.jwtTokenProvider = jwtTokenProvider;
    }

    @Operation(summary = "Cadastra um novo kit do amor")
    @ApiResponse(responseCode = "201", description = "Kit cadastrado com sucesso")
    @ApiResponse(responseCode = "400", description = "Dados inv├ílidos")
    @PostMapping
    public ResponseEntity<KitAmorResponseDto> create(
            @RequestBody @Valid KitAmorRequestDto dto,
            @RequestHeader(value = "X-Application-Token", required = false) String applicationToken) {
        validarAcessoPublico(dto.getPacienteId(), applicationToken);
        KitAmorResponseDto response = service.create(dto);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    private void validarAcessoPublico(Integer pacienteId, String applicationToken) {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        boolean equipeAutorizada = authentication != null && authentication.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN")
                        || a.getAuthority().equals("ROLE_MEDICO")
                        || a.getAuthority().equals("ROLE_ENFERMEIRO")
                        || a.getAuthority().equals("ROLE_ATENDENTE"));
        if (!equipeAutorizada && (applicationToken == null
                || !jwtTokenProvider.validateApplicationToken(applicationToken, pacienteId))) {
            throw new AccessDeniedException("Contexto da solicitacao invalido");
        }
    }

    @Operation(summary = "Atualiza um kit do amor")
    @ApiResponse(responseCode = "200", description = "Kit atualizado com sucesso")
    @ApiResponse(responseCode = "400", description = "Dados inv├ílidos")
    @PutMapping("/{id}")
    public ResponseEntity<KitAmorResponseDto> update(@PathVariable Integer id, @RequestBody @Valid KitAmorRequestDto dto) {
        KitAmorResponseDto response = service.update(id, dto);
        return ResponseEntity.status(HttpStatus.OK).body(response);
    }

    @Operation(summary = "Atualiza a cor e o status de entrega de um kit")
    @org.springframework.web.bind.annotation.PatchMapping("/{id}/entrega")
    public ResponseEntity<KitAmorResponseDto> atualizarEntrega(
            @PathVariable Integer id,
            @RequestBody @Valid br.com.amorEmMechas_Formulario.api.para.formulario.dto.kitAmor.KitEntregaRequestDto dto) {
        return ResponseEntity.ok(service.atualizarEntrega(id, dto));
    }

    @Operation(summary = "Lista todos os kits do amor com filtros opcionais")
    @ApiResponse(responseCode = "200", description = "Lista retornada com sucesso")
    @GetMapping
    public ResponseEntity<List<KitAmorResponseDto>> findAll(
            @RequestParam(required = false) String estado,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate dataInicio,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate dataFim) {
        if (estado != null || dataInicio != null || dataFim != null) {
            return ResponseEntity.ok(service.findWithFilters(estado, dataInicio, dataFim));
        }
        return ResponseEntity.ok(service.findAll());
    }

    @Operation(summary = "Busca kit do amor por ID")
    @ApiResponse(responseCode = "200", description = "Kit encontrado")
    @ApiResponse(responseCode = "404", description = "Kit n├úo encontrado")
    @GetMapping("/{id}")
    public ResponseEntity<KitAmorResponseDto> findById(@PathVariable Integer id) {
        return ResponseEntity.ok(service.findById(id));
    }

    @Operation(summary = "Remove um kit do amor por ID")
    @ApiResponse(responseCode = "204", description = "Kit removido com sucesso")
    @ApiResponse(responseCode = "404", description = "Kit n├úo encontrado")
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteById(@PathVariable Integer id) {
        service.deleteById(id);
        return ResponseEntity.noContent().build();
    }
}
