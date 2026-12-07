package br.com.amorEmMechas_Formulario.api.para.formulario.service.kitAmor;


import br.com.amorEmMechas_Formulario.api.para.formulario.dto.kitAmor.KitAmorRequestDto;
import br.com.amorEmMechas_Formulario.api.para.formulario.dto.kitAmor.KitAmorResponseDto;
import br.com.amorEmMechas_Formulario.api.para.formulario.entity.kitAmor.KitAmor;
import br.com.amorEmMechas_Formulario.api.para.formulario.entity.paciente.Paciente;
import br.com.amorEmMechas_Formulario.api.para.formulario.entity.solicitante.Solicitante;
import br.com.amorEmMechas_Formulario.api.para.formulario.exception.IdNotFoundException;
import br.com.amorEmMechas_Formulario.api.para.formulario.mapper.kitAmor.KitAmorMapper;
import br.com.amorEmMechas_Formulario.api.para.formulario.repository.kitAmor.KitAmorRepository;
import br.com.amorEmMechas_Formulario.api.para.formulario.repository.paciente.PacienteRepository;
import br.com.amorEmMechas_Formulario.api.para.formulario.repository.solicitante.SolicitanteRepository;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.List;

@Service
public class KitAmorService {


    private KitAmorMapper mapper;
    private KitAmorRepository repository;
    private SolicitanteRepository solicitanteRepository;
    private PacienteRepository pacienteRepository;


    public KitAmorService(KitAmorMapper mapper, PacienteRepository pacienteRepository, KitAmorRepository repository, SolicitanteRepository solicitanteRepository) {
        this.mapper = mapper;
        this.pacienteRepository = pacienteRepository;
        this.repository = repository;
        this.solicitanteRepository = solicitanteRepository;
    }

    public KitAmorResponseDto create(KitAmorRequestDto dto) {
        Solicitante solicitante = solicitanteRepository.findById(dto.getSolicitanteId())
                .orElseThrow(() -> new IdNotFoundException("ID SOLICITANTE: "
                        + dto.getSolicitanteId() + " N├úo Encontrado"));

        Paciente paciente = pacienteRepository.findById(dto.getPacienteId())
                .orElseThrow(() -> new IdNotFoundException
                        ("ID PACIENTE: " + dto.getPacienteId() + " N├úo Encontrado"));

        KitAmor kitaAmor = mapper.toEntity(dto);
        kitaAmor.setSolicitante(solicitante);
        kitaAmor.setPaciente(paciente);
        KitAmor saved = repository.save(kitaAmor);
        return mapper.toResponse(saved);
    }

    public List<KitAmorResponseDto> findAll() {
        return repository.findAll()
                .stream()
                .map(mapper::toResponse)
                .toList();
    }

    public List<KitAmorResponseDto> findWithFilters(String estado, LocalDate dataInicio, LocalDate dataFim) {
        return repository.findWithFilters(estado, dataInicio, dataFim)
                .stream()
                .map(mapper::toResponse)
                .toList();
    }

    public KitAmorResponseDto findById(Integer id) {
        KitAmor kitAmor = repository.findById(id)
                .orElseThrow(() -> new IdNotFoundException("ID KIT AMOR: " + id + " N├úo Encontrado"));
        return mapper.toResponse(kitAmor);
    }

    public void deleteById(Integer id) {
        if (!repository.existsById(id)) {
            throw new IdNotFoundException("ID KIT AMOR: " + id + " N├úo Encontrado");
        }
        repository.deleteById(id);
    }

    /** Atualiza cor e andamento da entrega; a data e preenchida quando o kit e entregue. */
    public KitAmorResponseDto atualizarEntrega(Integer id, br.com.amorEmMechas_Formulario.api.para.formulario.dto.kitAmor.KitEntregaRequestDto dto) {
        KitAmor kit = repository.findById(id)
                .orElseThrow(() -> new IdNotFoundException("ID KIT AMOR: " + id + " Nao Encontrado"));
        kit.setCorPeruca(dto.corPeruca().strip());
        kit.setStatusEntrega(dto.statusEntrega());
        if (!"ENTREGUE".equals(dto.statusEntrega())) {
            kit.setDataEntrega(null);
        } else if (kit.getDataEntrega() == null) {
            kit.setDataEntrega(LocalDate.now());
        }
        return mapper.toResponse(repository.save(kit));
    }

    public KitAmorResponseDto update (Integer id, KitAmorRequestDto dto){
        Solicitante solicitante = solicitanteRepository.findById(dto.getSolicitanteId())
                .orElseThrow(() -> new IdNotFoundException("ID SOLICITANTE: "
                        + dto.getSolicitanteId() + " N├úo Encontrado"));

        Paciente paciente = pacienteRepository.findById(dto.getPacienteId())
                .orElseThrow(()
                        ->new IdNotFoundException
                        ("ID PACIENTE: " + dto.getPacienteId() + " N├úo Encontrado"));

        KitAmor kitAmor = repository.findById(id).orElseThrow(() -> new IdNotFoundException("ID: " + id + " N├úo Encontrado"));

        kitAmor.setCorPeruca(dto.getCorPeruca());
        kitAmor.setPaciente(paciente);
        kitAmor.setSolicitante(solicitante);
        KitAmor save = repository.save(kitAmor);
        return mapper.toResponse(save);



    }

}
