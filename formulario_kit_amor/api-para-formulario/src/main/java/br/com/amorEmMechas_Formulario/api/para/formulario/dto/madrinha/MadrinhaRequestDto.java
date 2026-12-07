package br.com.amorEmMechas_Formulario.api.para.formulario.dto.madrinha;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.time.LocalDate;

public class MadrinhaRequestDto {

    @NotBlank
    private String nomeCompleto;

    @Email
    private String email;

    @NotNull
    private Integer horasVoluntarias;

    @NotBlank
    private String funcao;

    private LocalDate dataCadastro;

    @NotBlank
    private String status;

    private String colaboradorId;

    @jakarta.validation.constraints.AssertTrue(message = "E-mail e obrigatorio")
    public boolean isEmailInformado() {
        return (email != null && !email.isBlank()) || (colaboradorId != null && !colaboradorId.isBlank());
    }

    public String getNomeCompleto() {
        return nomeCompleto;
    }

    public void setNomeCompleto(String nomeCompleto) {
        this.nomeCompleto = nomeCompleto;
    }

    public String getEmail() {
        return email;
    }

    public void setEmail(String email) {
        this.email = email;
    }

    public Integer getHorasVoluntarias() {
        return horasVoluntarias;
    }

    public void setHorasVoluntarias(Integer horasVoluntarias) {
        this.horasVoluntarias = horasVoluntarias;
    }

    public String getFuncao() {
        return funcao;
    }

    public void setFuncao(String funcao) {
        this.funcao = funcao;
    }

    public LocalDate getDataCadastro() {
        return dataCadastro;
    }

    public void setDataCadastro(LocalDate dataCadastro) {
        this.dataCadastro = dataCadastro;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getColaboradorId() {
        return colaboradorId;
    }

    public void setColaboradorId(String colaboradorId) {
        this.colaboradorId = colaboradorId;
    }
}
