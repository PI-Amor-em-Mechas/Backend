package br.com.amorEmMechas_Formulario.api.para.formulario.dto.kitAmor;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record KitEntregaRequestDto(
        @NotBlank @Size(max = 45) String corPeruca,
        @NotBlank @Pattern(regexp = "PREPARANDO|EM_TRANSITO|ENTREGUE") String statusEntrega) {
}
