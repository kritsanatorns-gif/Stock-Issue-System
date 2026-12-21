using System.ComponentModel.DataAnnotations;

namespace StockIssueSystem.Api.Models;

public sealed class StockHeader
{
    public decimal VatRate { get; set; }
    public decimal VatAmount { get; set; }
    public decimal PurchaseSubtotal { get; set; }
    public bool HasVatSnapshot { get; set; }
    public int HeaderId { get; set; }

    [MaxLength(20)]
    public string DocType { get; set; } = string.Empty;

    [MaxLength(100)]
    public string PoInvoiceNo { get; set; } = string.Empty;

    [MaxLength(30)]
    public string RequestNo { get; set; } = string.Empty;

    [MaxLength(30)]
    public string ReceiveNo { get; set; } = string.Empty;

    [MaxLength(30)]
    public string SourceReceiveNo { get; set; } = string.Empty;

    [MaxLength(30)]
    public string CancelNo { get; set; } = string.Empty;

    [MaxLength(30)]
    public string AdjustNo { get; set; } = string.Empty;

    [MaxLength(20)]
    public string EmployeeId { get; set; } = string.Empty;

    public DateTime TransactionDate { get; set; } = DateTime.Now;

    [MaxLength(50)]
    public string Department { get; set; } = string.Empty;

    // แผนกของผู้ขอเบิก (ข้อมูลจาก HR.Division)
    [MaxLength(100)]
    public string Division { get; set; } = string.Empty;

    [MaxLength(100)]
    public string UnitRef { get; set; } = string.Empty;

    [MaxLength(200)]
    public string UnitName { get; set; } = string.Empty;

    [MaxLength(100)]
    public string RequesterName { get; set; } = string.Empty;

    public bool IsUrgent { get; set; }
    public bool IsHousekeeping { get; set; }

    [MaxLength(500)]
    public string UrgentRemark { get; set; } = string.Empty;

    [MaxLength(500)]
    public string BacklogReason { get; set; } = string.Empty;

    [MaxLength(500)]
    public string DenialReason { get; set; } = string.Empty;

    [MaxLength(255)]
    public string Remark { get; set; } = string.Empty;

    public int Status { get; set; } = 1;
    public DateTime? ApprovedAt { get; set; }
    public int? ApprovedBy { get; set; }

    // Links an ISSUE document back to the requisition it fulfills.
    public int? SourceRequisitionId { get; set; }

    public int? SupplierId { get; set; }

    [MaxLength(20)]
    public string CreateBy { get; set; } = string.Empty;

    public DateTime CreateDate { get; set; } = DateTime.Now;

    public List<StockDetail> Details { get; set; } = [];
}
