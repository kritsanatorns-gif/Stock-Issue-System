namespace StockIssueSystem.Api.Models.DTOs;

public sealed class StockIssueDetailDto
{
    public int ReversibleQty { get; set; }
    public int ReversedQty { get; set; }
    public decimal UnitVat { get; set; }
    public decimal TotalVat { get; set; }
    public decimal UnitCostIncludingVat => UnitCost + UnitVat;
    public decimal TotalCostIncludingVat => TotalCost + TotalVat;
    public string Barcode { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string CostLot { get; set; } = string.Empty;
    public int DetailId { get; set; }
    public int LineNo { get; set; }
    public decimal MinQty { get; set; }
    public string ProductName { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    public decimal? ReceiveQuantity { get; set; }
    public string ReceiveUnit { get; set; } = string.Empty;
    public decimal StockQty { get; set; }
    public decimal TotalCost { get; set; }
    public decimal UnitCost { get; set; }
    public string Unit { get; set; } = string.Empty;
}
