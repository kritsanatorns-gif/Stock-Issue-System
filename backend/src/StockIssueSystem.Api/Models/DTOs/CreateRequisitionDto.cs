namespace StockIssueSystem.Api.Models.DTOs;

public sealed class CreateRequisitionDto
{
    public int EmployeeId { get; set; }
    // Department = ฝ่าย (HR.Department), Division = แผนก (HR.Division)
    public string Department { get; set; } = string.Empty;
    public string Division { get; set; } = string.Empty;
    public string UnitRef { get; set; } = string.Empty;
    public string UnitName { get; set; } = string.Empty;
    public string RequesterName { get; set; } = string.Empty;
    public bool IsUrgent { get; set; }
    public bool? IsHousekeeping { get; set; }
    public string UrgentRemark { get; set; } = string.Empty;
    public string Remark { get; set; } = string.Empty;
    public IReadOnlyList<CreateStockIssueDetailDto> Items { get; set; } = [];
}
